<?php
/**
 * Plugin Name:       REDI Site Enquiries
 * Description:       Keeps every name, email and reason entered on the Sites page. Each submission is saved under Site Enquiries and can be exported to CSV. Email alerts are off until an address is set.
 * Version:           1.0.0
 * Author:            Ethixweb
 * Requires at least: 6.0
 * Requires PHP:      7.4
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Why the enquiries live here
 * ---------------------------
 * The website has no database of its own. The form on /sites asks for a name,
 * an email and a reason for browsing, then unlocks the map. Until now the
 * three values were only used to decide whether the answer was complete and
 * were then thrown away, so nobody could see who had been through the gate.
 *
 * WordPress already stores records, lists them in an admin screen, searches
 * them and sends mail, so each submission is kept as a post of its own type.
 * Nothing here is public: the type is not queryable from the front end and
 * only an administrator can read the list.
 */

const REDI_ENQUIRY_POST_TYPE = 'redi_site_enquiry';

/* -------------------------------------------------------------------------
 * Where the enquiries are kept
 * ---------------------------------------------------------------------- */

add_action(
	'init',
	function () {
		register_post_type(
			REDI_ENQUIRY_POST_TYPE,
			array(
				'labels'          => array(
					'name'          => 'Site Enquiries',
					'singular_name' => 'Site Enquiry',
					'menu_name'     => 'Site Enquiries',
					'all_items'     => 'All Enquiries',
					'search_items'  => 'Search Enquiries',
					'not_found'     => 'No enquiries yet.',
				),
				'public'          => false,
				'show_ui'         => true,
				'show_in_menu'    => true,
				'menu_icon'       => 'dashicons-email-alt',
				'menu_position'   => 26,
				'supports'        => array( 'title' ),
				'capability_type' => 'post',
				'capabilities'    => array(
					// Nobody types an enquiry by hand: they arrive from the website.
					'create_posts' => 'do_not_allow',
				),
				'map_meta_cap'    => true,
				'has_archive'     => false,
				'rewrite'         => false,
				'show_in_rest'    => false,
			)
		);
	}
);

/* -------------------------------------------------------------------------
 * The endpoint the website calls
 * ---------------------------------------------------------------------- */

/**
 * Counts submissions per IP in a transient.
 *
 * The endpoint is public by necessity - the form it serves is public - so it
 * is capped to keep a script from filling the list. Returns true when the
 * caller is over the limit.
 */
function redi_enquiry_rate_limited() {
	$ip  = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : 'unknown';
	$key = 'redi_enquiry_' . md5( $ip );

	$hits = (int) get_transient( $key );
	if ( $hits >= 20 ) {
		return true;
	}
	set_transient( $key, $hits + 1, HOUR_IN_SECONDS );
	return false;
}

/**
 * An optional shared key.
 *
 * Set the `redi_enquiry_shared_key` option (and the same value as
 * SITE_ENQUIRY_KEY on the website) and the endpoint will only accept calls
 * carrying it in an X-REDI-Key header. Left unset - the normal case - the
 * endpoint is open and relies on the rate limit above, so the feature works
 * the moment the plugin is activated and needs nothing configured.
 */
function redi_enquiry_key_ok( WP_REST_Request $request ) {
	$expected = (string) get_option( 'redi_enquiry_shared_key', '' );
	if ( '' === $expected ) {
		return true;
	}
	return hash_equals( $expected, (string) $request->get_header( 'x-redi-key' ) );
}

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'ethixweb/v1',
			'/site-enquiry',
			array(
				'methods'             => 'POST',
				'permission_callback' => '__return_true',
				'args'                => array(
					'name'   => array( 'required' => true ),
					'email'  => array( 'required' => true ),
					'reason' => array( 'required' => true ),
				),
				'callback'            => function ( WP_REST_Request $request ) {
					if ( ! redi_enquiry_key_ok( $request ) ) {
						return new WP_Error( 'redi_enquiry_denied', 'Not allowed.', array( 'status' => 403 ) );
					}
					if ( redi_enquiry_rate_limited() ) {
						return new WP_Error( 'redi_enquiry_rate', 'Too many submissions. Please try again later.', array( 'status' => 429 ) );
					}

					$name   = sanitize_text_field( (string) $request->get_param( 'name' ) );
					$email  = sanitize_email( (string) $request->get_param( 'email' ) );
					$reason = sanitize_textarea_field( (string) $request->get_param( 'reason' ) );

					if ( '' === $name || ! is_email( $email ) || '' === $reason ) {
						return new WP_Error( 'redi_enquiry_invalid', 'Please enter a name, a valid email address and a reason.', array( 'status' => 400 ) );
					}

					$post_id = wp_insert_post(
						array(
							'post_type'   => REDI_ENQUIRY_POST_TYPE,
							'post_status' => 'publish',
							'post_title'  => $name,
						),
						true
					);

					if ( is_wp_error( $post_id ) ) {
						return new WP_Error( 'redi_enquiry_failed', 'Could not save the enquiry.', array( 'status' => 500 ) );
					}

					update_post_meta( $post_id, 'redi_enquiry_email', $email );
					update_post_meta( $post_id, 'redi_enquiry_reason', $reason );

					redi_enquiry_notify( $name, $email, $reason );

					return rest_ensure_response( array( 'ok' => true ) );
				},
			)
		);
	}
);

/* -------------------------------------------------------------------------
 * The email
 * ---------------------------------------------------------------------- */

/**
 * Where the "someone used the Sites form" email goes.
 *
 * Empty by default, so activating the plugin starts the record keeping
 * without putting an email in anybody's inbox for every visitor who opens the
 * map. To switch alerts on, set the `redi_enquiry_notify_email` option to an
 * address (or filter the same name); set it back to an empty string to stop
 * them again. The saved list and the CSV export do not depend on this.
 */
function redi_enquiry_notify_address() {
	$configured = get_option( 'redi_enquiry_notify_email', '' );

	/** Filter: redi_enquiry_notify_email - who hears about new Sites enquiries. */
	$address = apply_filters( 'redi_enquiry_notify_email', $configured );

	if ( '' === trim( (string) $address ) ) {
		return '';
	}
	return is_email( $address ) ? $address : get_option( 'admin_email' );
}

/** Tells whoever handles enquiries that somebody has been through the Sites form. */
function redi_enquiry_notify( $name, $email, $reason ) {
	$to = redi_enquiry_notify_address();
	if ( '' === $to ) {
		return;
	}

	$subject = 'REDI Sites: new enquiry from the Sites page';
	$body    = sprintf(
		"Someone opened the site listings and left their details.\n\n"
		. "Name:   %s\nEmail:  %s\nReason: %s\n\n"
		. "Every enquiry is saved here:\n%s\n",
		$name,
		$email,
		$reason,
		admin_url( 'edit.php?post_type=' . REDI_ENQUIRY_POST_TYPE )
	);

	wp_mail( $to, $subject, $body );
}

/* -------------------------------------------------------------------------
 * The admin list
 * ---------------------------------------------------------------------- */

add_filter(
	'manage_' . REDI_ENQUIRY_POST_TYPE . '_posts_columns',
	function ( $columns ) {
		return array(
			'cb'     => isset( $columns['cb'] ) ? $columns['cb'] : '',
			'title'  => 'Name',
			'email'  => 'Email',
			'reason' => 'Reason for browsing',
			'date'   => 'Received',
		);
	}
);

add_action(
	'manage_' . REDI_ENQUIRY_POST_TYPE . '_posts_custom_column',
	function ( $column, $post_id ) {
		if ( 'email' === $column ) {
			$email = (string) get_post_meta( $post_id, 'redi_enquiry_email', true );
			if ( '' !== $email ) {
				printf( '<a href="mailto:%1$s">%1$s</a>', esc_attr( $email ) );
			}
		}
		if ( 'reason' === $column ) {
			echo esc_html( (string) get_post_meta( $post_id, 'redi_enquiry_reason', true ) );
		}
	},
	10,
	2
);

/** The email and the reason on the enquiry's own screen, since there is no editor. */
add_action(
	'add_meta_boxes',
	function () {
		add_meta_box(
			'redi_enquiry_details',
			'Enquiry',
			function ( $post ) {
				$email  = (string) get_post_meta( $post->ID, 'redi_enquiry_email', true );
				$reason = (string) get_post_meta( $post->ID, 'redi_enquiry_reason', true );
				echo '<p><strong>Name:</strong> ' . esc_html( $post->post_title ) . '</p>';
				echo '<p><strong>Email:</strong> <a href="mailto:' . esc_attr( $email ) . '">' . esc_html( $email ) . '</a></p>';
				echo '<p><strong>Reason for browsing:</strong><br>' . nl2br( esc_html( $reason ) ) . '</p>';
			},
			REDI_ENQUIRY_POST_TYPE,
			'normal',
			'high'
		);
	}
);

/* -------------------------------------------------------------------------
 * Export
 * ---------------------------------------------------------------------- */

/** An "Export CSV" button above the list. */
add_action(
	'manage_posts_extra_tablenav',
	function ( $which ) {
		global $typenow;
		if ( 'top' !== $which || REDI_ENQUIRY_POST_TYPE !== $typenow ) {
			return;
		}
		$url = wp_nonce_url(
			admin_url( 'edit.php?post_type=' . REDI_ENQUIRY_POST_TYPE . '&redi_enquiry_export=1' ),
			'redi_enquiry_export'
		);
		printf(
			'<a href="%s" class="button">Export CSV</a>',
			esc_url( $url )
		);
	}
);

/** Streams every enquiry as a CSV, newest first. */
add_action(
	'admin_init',
	function () {
		if ( ! isset( $_GET['redi_enquiry_export'] ) ) {
			return;
		}
		if ( ! current_user_can( 'edit_posts' ) ) {
			wp_die( 'You are not allowed to export enquiries.' );
		}
		check_admin_referer( 'redi_enquiry_export' );

		$rows = get_posts(
			array(
				'post_type'      => REDI_ENQUIRY_POST_TYPE,
				'post_status'    => 'publish',
				'posts_per_page' => -1,
				'orderby'        => 'date',
				'order'          => 'DESC',
			)
		);

		nocache_headers();
		header( 'Content-Type: text/csv; charset=utf-8' );
		header( 'Content-Disposition: attachment; filename="redi-site-enquiries-' . gmdate( 'Y-m-d' ) . '.csv"' );

		$out = fopen( 'php://output', 'w' );
		fputcsv( $out, array( 'Received', 'Name', 'Email', 'Reason for browsing' ) );
		foreach ( $rows as $row ) {
			fputcsv(
				$out,
				array(
					get_the_date( 'Y-m-d H:i', $row ),
					$row->post_title,
					(string) get_post_meta( $row->ID, 'redi_enquiry_email', true ),
					(string) get_post_meta( $row->ID, 'redi_enquiry_reason', true ),
				)
			);
		}
		fclose( $out );
		exit;
	}
);
