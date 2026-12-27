UPDATE users
SET password=NULL
WHERE email='twiggy.readme.demo@example.com';
DELETE FROM sessions
WHERE owner IN (SELECT id FROM users WHERE email='twiggy.readme.demo@example.com');
