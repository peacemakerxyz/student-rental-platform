HOW TO RUN THE SYSTEM TEST
py -m pip install playwright
py -m playwright install chromium

RUN THIS  
$env:ISKORENT_TEST_EMAIL = "ivanavelino@pup.edu.ph"
$env:ISKORENT_TEST_PASSWORD = "demo1234"
py tests\system_tests.py