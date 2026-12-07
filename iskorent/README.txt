PUP IskoRENT - Custom Profile Picture Update
=============================================

Included files (matching your project folder structure):
1. iskorent.sql                  - Full updated database schema (for fresh installs)
2. add_avatar_migration.sql      - Run ONLY this in phpMyAdmin if you already have data
3. api/bootstrap.php             - Updated current_user() to include avatar_url
4. api/auth.php                  - Updated user_for_browser() to include avatar_url
5. api/profile.php               - Added update_avatar & remove_avatar endpoints
6. assets/app.js                 - Added avatar rendering, live preview, upload & remove UI
                                   (Note: if your app.js is in the root folder instead of
                                   assets/, place app.js wherever your existing app.js is.)

How to apply:
1. Open phpMyAdmin -> select `pup_iskorent` -> SQL tab -> run `add_avatar_migration.sql`.
2. Extract and overwrite `api/bootstrap.php`, `api/auth.php`, `api/profile.php`, and `app.js`
   in your XAMPP project folder (e.g., C:\xampp\htdocs\iskorent\).
3. Hard-refresh your browser (Ctrl + Shift + R) and click your profile avatar in the top-right
   corner to upload, preview, change, or remove your profile picture.
