<?php
declare(strict_types=1);
/* =====================================================================
   mailer.php - sends the 6-digit verification code.

   MAIL_MODE 'log'  : appends the message to storage/mail.log (localhost testing).
   MAIL_MODE 'smtp' : sends a real email with PHPMailer. Install it once:
                        composer require phpmailer/phpmailer   (inside the api folder)
                      or download PHPMailer and put it in api/PHPMailer/src/.
   ===================================================================== */

function send_verification_email(string $to, string $name, string $code): bool
{
    $subject = 'Your IskoRENT verification code';
    $body    = "Hi $name,\n\nYour IskoRENT verification code is: $code\n\n"
             . 'It expires in ' . OTP_TTL_MINUTES . " minutes. If you did not sign up, ignore this email.\n"
             . "Never share this code with anyone.\n";

    if (MAIL_MODE !== 'smtp') {
        $folder = dirname(__DIR__) . '/storage';
        if (!is_dir($folder)) {
            mkdir($folder, 0755, true);
        }
        return file_put_contents($folder . '/mail.log',
            '[' . date('Y-m-d H:i:s') . "] To: $to | Code: $code\n", FILE_APPEND | LOCK_EX) !== false;
    }

    foreach ([__DIR__ . '/vendor/autoload.php'] as $autoload) {
        if (is_file($autoload)) {
            require_once $autoload;
        }
    }
    if (!class_exists('PHPMailer\\PHPMailer\\PHPMailer') && is_file(__DIR__ . '/PHPMailer/src/PHPMailer.php')) {
        require_once __DIR__ . '/PHPMailer/src/Exception.php';
        require_once __DIR__ . '/PHPMailer/src/PHPMailer.php';
        require_once __DIR__ . '/PHPMailer/src/SMTP.php';
    }
    if (!class_exists('PHPMailer\\PHPMailer\\PHPMailer')) {
        error_log('IskoRENT: PHPMailer is not installed, so the verification email was not sent.');
        return false;
    }
    try {
        $mail = new PHPMailer\PHPMailer\PHPMailer(true);
        $mail->isSMTP();
        $mail->Host       = SMTP_HOST;
        $mail->Port       = (int) SMTP_PORT;
        $mail->SMTPAuth   = true;
        $mail->Username   = SMTP_USER;
        $mail->Password   = SMTP_PASS;
        $mail->SMTPSecure = PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_STARTTLS;
        $mail->setFrom(MAIL_FROM, MAIL_FROM_NAME);
        $mail->addAddress($to, $name);
        $mail->Subject = $subject;
        $mail->Body    = $body;
        $mail->send();
        return true;
    } catch (Throwable $error) {
        error_log('IskoRENT mail error: ' . $error->getMessage());
        return false;
    }
}
