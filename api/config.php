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

// Sign-in protection: wrong passwords allowed within LOGIN_LOCK_MINUTES before sign-in is refused
const LOGIN_MAX_TRIES_PER_EMAIL = 5;
const LOGIN_MAX_TRIES_PER_IP    = 20;
const LOGIN_LOCK_MINUTES        = 15;

// Longest rental allowed in one request
const MAX_RENTAL_DAYS  = 30;
const MAX_RENTAL_HOURS = 12;
