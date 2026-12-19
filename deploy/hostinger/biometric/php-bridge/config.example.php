<?php

// Copy this file OUTSIDE public_html, for example:
// /home/YOUR_HOSTING_USER/private/bio-bridge-config.php
// Set the same privately generated value as BIOMETRIC_BRIDGE_SECRET in the Node.js app.
// Never commit the completed file, paste it into chat or place it under public_html.
return [
    'shared_secret' => '',

    // Optional extra PHP-side restriction. Normally leave this empty and manage the
    // source network in Super Admin → Biometric Capture, where no redeploy is needed.
    // If used here, enter a public IP/CIDR such as ['203.0.113.25/32'].
    'allowed_ips' => [],
];
