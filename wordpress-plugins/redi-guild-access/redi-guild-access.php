<?php
/**
 * Plugin Name:       REDI Guild Access
 * Description:       Member accounts for the Site Selectors Guild portal. Visitors request access, an administrator approves them from Users, and WordPress emails them a link to set their password. Serves the two endpoints the website uses to register and sign people in.
 * Version:           1.1.0
 * Author:            Ethixweb
 * Requires at least: 6.0
 * Requires PHP:      7.4
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Why accounts live here
 * ----------------------
 * The website has no database. WordPress already has users, roles, password
 * hashing, password-reset email and an admin screen to manage people, and the
 * client already pays for it. Building any of that again on the site would
 * cost more and be worse.
 *
 * The two roles
 * -------------
 * `guild_pending`  someone who asked for access. Has no capabilities at all
 *                  and is refused by the login endpoint below, so an
 *                  unapproved request cannot be used to sign in.
 * `guild_member`   approved. Still has no wp-admin capabilities - these are
 *                  website visitors, not WordPress editors. The role exists
 *                  purely as the flag the login endpoint checks.
 *
 * Neither role can edit anything in WordPress. Approving somebody gives them
 * the members-only map on the website and nothing else.
 */

const REDI_GUILD_PENDING = 'guild_pending';
const REDI_GUILD_MEMBER  = 'guild_member';

/** Both roles are capability-free on purpose. See the note above. */
function redi_guild_register_roles() {
	add_role( REDI_GUILD_PENDING, 'Guild Member (pending)', array() );
	add_role( REDI_GUILD_MEMBER, 'Guild Member', array() );
}
register_activation_hook( __FILE__, 'redi_guild_register_roles' );

// Roles are stored in the database once, but re-adding is a no-op, so this
// also repairs an install where the roles were removed by hand.
add_action( 'init', 'redi_guild_register_roles' );

/* -------------------------------------------------------------------------
 * Rate limiting
 * ---------------------------------------------------------------------- */

/**
 * Counts attempts per IP in a transient.
 *
 * The login endpoint is a password-guessing target the moment it exists, and
 * the request-access endpoint is a spam target. Both are public by necessity,
 * so both are capped. Transients are used rather than a table because they
 * expire on their own and this does not need to survive a cache flush.
 *
 * Returns true when the caller is over the limit.
 */
function redi_guild_rate_limited( $bucket, $limit, $window ) {
	$ip = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : 'unknown';
	$key = 'redi_guild_' . $bucket . '_' . md5( $ip );

	$hits = (int) get_transient( $key );
	if ( $hits >= $limit ) {
		return true;
	}
	set_transient( $key, $hits + 1, $window );
	return false;
}

/* -------------------------------------------------------------------------
 * The two endpoints the website calls
 * ---------------------------------------------------------------------- */

add_action(
	'rest_api_init',
	function () {

		/**
		 * Someone asks for access.
		 *
		 * Always answers the same way whether or not the address is already
		 * registered. Telling an anonymous caller "that email already exists"
		 * turns this into a way to test which addresses have accounts, and the
		 * person filling the form gains nothing from knowing.
		 */
		register_rest_route(
			'ethixweb/v1',
			'/guild/request-access',
			array(
				'methods'             => 'POST',
				'permission_callback' => '__return_true',
				'args'                => array(
					'name'  => array( 'required' => true ),
					'email' => array( 'required' => true ),
				),
				'callback'            => function ( WP_REST_Request $request ) {
					if ( redi_guild_rate_limited( 'request', 5, HOUR_IN_SECONDS ) ) {
						return new WP_Error( 'redi_guild_rate', 'Too many requests. Please try again later.', array( 'status' => 429 ) );
					}

					$name  = sanitize_text_field( (string) $request->get_param( 'name' ) );
					$email = sanitize_email( (string) $request->get_param( 'email' ) );

					if ( '' === $name || ! is_email( $email ) ) {
						return new WP_Error( 'redi_guild_invalid', 'Please enter your name and a valid email address.', array( 'status' => 400 ) );
					}

					// Already known: say nothing either way.
					if ( email_exists( $email ) ) {
						return rest_ensure_response( array( 'ok' => true ) );
					}

					$user_id = wp_insert_user(
						array(
							'user_login'   => $email,
							'user_email'   => $email,
							'display_name' => $name,
							'first_name'   => $name,
							// A long random password nobody is told. The account
							// cannot be used until an administrator approves it,
							// and the member sets their own password from the
							// email WordPress sends at that point.
							'user_pass'    => wp_generate_password( 32, true, true ),
							'role'         => REDI_GUILD_PENDING,
						)
					);

					if ( is_wp_error( $user_id ) ) {
						return new WP_Error( 'redi_guild_failed', 'Could not submit your request. Please try again.', array( 'status' => 500 ) );
					}

					update_user_meta( $user_id, 'redi_guild_requested_at', current_time( 'mysql' ) );
					redi_guild_notify_admin( $name, $email );

					return rest_ensure_response( array( 'ok' => true ) );
				},
			)
		);

		/**
		 * A member signs in.
		 *
		 * `wp_authenticate` does the password check, so hashing and WordPress's
		 * own login protections apply. Only an approved `guild_member` is
		 * accepted: a pending account, an administrator, or any other WordPress
		 * user is refused, so this endpoint cannot be used to test or use
		 * wp-admin credentials.
		 *
		 * Every failure returns the same message. Distinguishing "no such user"
		 * from "wrong password" tells an attacker which addresses are real.
		 */
		register_rest_route(
			'ethixweb/v1',
			'/guild/login',
			array(
				'methods'             => 'POST',
				'permission_callback' => '__return_true',
				'args'                => array(
					'email'    => array( 'required' => true ),
					'password' => array( 'required' => true ),
				),
				'callback'            => function ( WP_REST_Request $request ) {
					if ( redi_guild_rate_limited( 'login', 10, 15 * MINUTE_IN_SECONDS ) ) {
						return new WP_Error( 'redi_guild_rate', 'Too many attempts. Please try again later.', array( 'status' => 429 ) );
					}

					$email    = sanitize_email( (string) $request->get_param( 'email' ) );
					$password = (string) $request->get_param( 'password' );
					$failure  = new WP_Error( 'redi_guild_denied', 'Those details did not match an approved member account.', array( 'status' => 401 ) );

					if ( ! is_email( $email ) || '' === $password ) {
						return $failure;
					}

					$user = wp_authenticate( $email, $password );
					if ( is_wp_error( $user ) ) {
						return $failure;
					}
					if ( ! in_array( REDI_GUILD_MEMBER, (array) $user->roles, true ) ) {
						return $failure;
					}

					return rest_ensure_response(
						array(
							'ok'    => true,
							'email' => $user->user_email,
							'name'  => $user->display_name,
						)
					);
				},
			)
		);
	}
);

/**
 * Where the "someone wants access" email goes.
 *
 * Nicki by name, at the client's request (2026-12-16), rather than whoever
 * happens to be WordPress's administrator address - the person who approves
 * members and the person who gets WordPress's own admin mail are not the same
 * job, and tying them together means an unrelated settings change silently
 * redirects the approvals.
 *
 * To change it without touching this file, set the `redi_guild_notify_email`
 * option in WordPress, or add a filter on the same name. An address that does
 * not validate is ignored and the site administrator gets the mail instead, so
 * a typo delays an approval rather than losing the request.
 */
function redi_guild_notify_address() {
	$configured = get_option( 'redi_guild_notify_email', 'Nicki@REDISites.com' );

	/** Filter: redi_guild_notify_email - who receives new access requests. */
	$address = apply_filters( 'redi_guild_notify_email', $configured );

	return is_email( $address ) ? $address : get_option( 'admin_email' );
}

/** Tells whoever approves members that somebody is waiting, so requests are not missed. */
function redi_guild_notify_admin( $name, $email ) {
	$to      = redi_guild_notify_address();
	$subject = 'REDI Sites: someone has requested Guild portal access';
	$body    = sprintf(
		"%s (%s) has requested access to the Site Selectors Guild portal.\n\n"
		. "Approve them here, then WordPress emails them a link to set their own password:\n%s\n",
		$name,
		$email,
		admin_url( 'users.php?role=' . REDI_GUILD_PENDING )
	);
	wp_mail( $to, $subject, $body );
}

/* -------------------------------------------------------------------------
 * Approving somebody
 * ---------------------------------------------------------------------- */

/**
 * Approve and Remove links on the Users screen.
 *
 * Deliberately not a settings page of its own. Approvals live where the
 * client already manages people, the pending list is one click from the
 * admin menu, and nothing new has to be learned. Filter the Users screen by
 * "Guild Member (pending)" to see who is waiting.
 */
add_filter(
	'user_row_actions',
	function ( $actions, $user ) {
		if ( ! current_user_can( 'promote_users' ) ) {
			return $actions;
		}
		if ( in_array( REDI_GUILD_PENDING, (array) $user->roles, true ) ) {
			$approve = wp_nonce_url(
				admin_url( 'users.php?redi_guild_action=approve&user=' . $user->ID ),
				'redi_guild_approve_' . $user->ID
			);
			$actions['redi_guild_approve'] = '<a href="' . esc_url( $approve ) . '" style="color:#0a7c2f;font-weight:600;">Approve Guild access</a>';
		}
		if ( in_array( REDI_GUILD_MEMBER, (array) $user->roles, true ) ) {
			$revoke = wp_nonce_url(
				admin_url( 'users.php?redi_guild_action=revoke&user=' . $user->ID ),
				'redi_guild_revoke_' . $user->ID
			);
			$actions['redi_guild_revoke'] = '<a href="' . esc_url( $revoke ) . '" style="color:#b32d2e;">Revoke Guild access</a>';
		}
		return $actions;
	},
	10,
	2
);

/**
 * Carries out an approval or a revocation.
 *
 * Capability and nonce are both checked: the capability stops a logged-in
 * subscriber approving people, and the nonce stops somebody being tricked
 * into approving an account by following a link.
 */
add_action(
	'admin_init',
	function () {
		if ( ! isset( $_GET['redi_guild_action'], $_GET['user'] ) ) {
			return;
		}
		$action  = sanitize_key( wp_unslash( $_GET['redi_guild_action'] ) );
		$user_id = absint( $_GET['user'] );
		if ( ! in_array( $action, array( 'approve', 'revoke' ), true ) || ! $user_id ) {
			return;
		}
		if ( ! current_user_can( 'promote_users' ) ) {
			wp_die( esc_html__( 'You are not allowed to change Guild access.' ) );
		}
		check_admin_referer( 'redi_guild_' . $action . '_' . $user_id );

		$user = get_userdata( $user_id );
		if ( ! $user ) {
			return;
		}

		if ( 'approve' === $action ) {
			$user->set_role( REDI_GUILD_MEMBER );
			update_user_meta( $user_id, 'redi_guild_approved_at', current_time( 'mysql' ) );
			// WordPress's own "set your password" email. No mail service to buy,
			// and the link it sends is single-use and expiring, so we never
			// create or transmit a password ourselves.
			wp_send_new_user_notifications( $user_id, 'user' );
			$notice = 'approved';
		} else {
			$user->set_role( REDI_GUILD_PENDING );
			$notice = 'revoked';
		}

		wp_safe_redirect( admin_url( 'users.php?redi_guild_notice=' . $notice ) );
		exit;
	}
);

/** Confirms what happened, so an approval is never a silent click. */
add_action(
	'admin_notices',
	function () {
		if ( empty( $_GET['redi_guild_notice'] ) ) {
			return;
		}
		$notice = sanitize_key( wp_unslash( $_GET['redi_guild_notice'] ) );
		$text   = 'approved' === $notice
			? 'Guild access approved. They have been emailed a link to set their password.'
			: 'Guild access revoked. They can no longer sign in to the member portal.';
		printf(
			'<div class="notice notice-%s is-dismissible"><p>%s</p></div>',
			'approved' === $notice ? 'success' : 'warning',
			esc_html( $text )
		);
	}
);

/** A "Guild access" column so the Users screen shows status at a glance. */
add_filter(
	'manage_users_columns',
	function ( $columns ) {
		$columns['redi_guild'] = 'Guild access';
		return $columns;
	}
);
add_filter(
	'manage_users_custom_column',
	function ( $value, $column, $user_id ) {
		if ( 'redi_guild' !== $column ) {
			return $value;
		}
		$roles = (array) get_userdata( $user_id )->roles;
		if ( in_array( REDI_GUILD_MEMBER, $roles, true ) ) {
			return '<span style="color:#0a7c2f;font-weight:600;">Approved</span>';
		}
		if ( in_array( REDI_GUILD_PENDING, $roles, true ) ) {
			$since = get_user_meta( $user_id, 'redi_guild_requested_at', true );
			return '<span style="color:#b26200;font-weight:600;">Awaiting approval</span>'
				. ( $since ? '<br><span style="color:#666;">' . esc_html( $since ) . '</span>' : '' );
		}
		return '—';
	},
	10,
	3
);

/* -------------------------------------------------------------------------
 * Getting members back to the website (1.1.0)
 * ---------------------------------------------------------------------- */

/**
 * The website's Guild Login page. Members never use wp-admin; every link this
 * plugin causes WordPress to show them should lead back here instead.
 *
 * Defaults to the production site. To point a staging WordPress at a staging
 * website, set the option: `wp option update redi_guild_login_url <url>`.
 */
function redi_guild_login_url() {
	$url = get_option( 'redi_guild_login_url' );
	return is_string( $url ) && '' !== $url ? $url : 'https://www.redisites.com/guild-login';
}

function redi_guild_is_guild_user( $user ) {
	if ( ! ( $user instanceof WP_User ) ) {
		return false;
	}
	$roles = (array) $user->roles;
	return in_array( REDI_GUILD_MEMBER, $roles, true ) || in_array( REDI_GUILD_PENDING, $roles, true );
}

/**
 * The set-password email sent on approval.
 *
 * WordPress's default reads as a generic "[Site] Login Details" message about
 * a WordPress account, which is not what a Guild member signed up for. The
 * link it carries is kept exactly as WordPress built it (single use,
 * expiring); only the wording around it changes, and it now says where to
 * sign in afterwards.
 */
add_filter(
	'wp_new_user_notification_email',
	function ( $email, $user ) {
		if ( ! redi_guild_is_guild_user( $user ) ) {
			return $email;
		}
		$email['subject'] = 'Your REDI Sites Guild portal access';
		$email['message'] =
			sprintf( "Hi %s,\n\n", $user->display_name ? $user->display_name : $user->user_email ) .
			"Your access to the REDI Sites portal for Site Selectors Guild members has been set up.\n\n" .
			"Choose your password using the link below. It works once and expires, so please use it soon.\n\n" .
			$email['message'] . "\n" .
			"Once your password is saved, sign in here:\n" . redi_guild_login_url() . "\n\n" .
			"Questions? Contact Nicki Dallison at Nicki@REDISites.com.\n";
		return $email;
	},
	10,
	2
);

/**
 * After a member saves a new password (first time or a reset), WordPress
 * would show its own "log in" screen, which leads to wp-admin, where a member
 * has no access. Send them to the website's Guild Login instead.
 */
add_action(
	'after_password_reset',
	function ( $user ) {
		if ( redi_guild_is_guild_user( $user ) ) {
			wp_redirect( add_query_arg( 'password-set', '1', redi_guild_login_url() ) );
			exit;
		}
	}
);

/** And if a member does sign in at wp-login.php, the same: back to the website. */
add_filter(
	'login_redirect',
	function ( $redirect_to, $requested, $user ) {
		return redi_guild_is_guild_user( $user ) ? redi_guild_login_url() : $redirect_to;
	},
	10,
	3
);

/*
 * wp_safe_redirect(), which wp-login.php uses for login_redirect, refuses hosts
 * WordPress does not know and silently sends the
 * visitor to wp-admin instead. Allow the website host explicitly.
 */
add_filter(
	'allowed_redirect_hosts',
	function ( $hosts ) {
		$host = wp_parse_url( redi_guild_login_url(), PHP_URL_HOST );
		if ( $host ) {
			$hosts[] = $host;
		}
		return $hosts;
	}
);

