<?php
// Database settings. These must match the account created at the bottom of renthub.sql.
// Change DB_PASS here AND in renthub.sql (CREATE USER ... IDENTIFIED BY '...') to the same value.
const DB_HOST = '127.0.0.1';
const DB_NAME = 'pup_iskorent';
const DB_USER = 'iskorent_app';
const DB_PASS = 'GROUP3';

// Demo password given to the four sample accounts by setup.php
const DEMO_PASSWORD = 'demo1234';

// Campuses a student may pick at sign-up (must match the values stored in users.campus)
const CAMPUSES = ['PUP Manila - CEA', 'PUP Manila - COC', 'PUP Manila - ITECH', 'PUP Manila - Main'];

// Photo uploads: allowed types and maximum size (bytes)
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
