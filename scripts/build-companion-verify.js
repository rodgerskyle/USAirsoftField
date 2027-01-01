// Match the waiver's production environment without loading the field website in the frame.
const fs = require('fs');
const path = require('path');
process.env.NODE_ENV = 'production';
require('react-scripts/config/env');

const guestKey = require('./check-guest-waiver-key.cjs').guestKey(process.env);
const key = (process.env.REACT_APP_RECAPTCHA_V3_SITE_KEY || '').trim();
const siteKey = /^[A-Za-z0-9_-]+$/.test(key) ? key : '';
if (!siteKey) console.warn('Companion waiver verification unavailable: reCAPTCHA site key is missing or invalid.');

const template = fs.readFileSync(path.join(__dirname, 'companion-verify.html'), 'utf8');
const directory = path.resolve(process.env.BUILD_PATH || 'build', 'companion-verify');
fs.mkdirSync(directory, { recursive: true });
fs.writeFileSync(path.join(directory, 'index.html'), template.replace('%SITE_KEY%', siteKey));

const guestDirectory = path.join(directory, 'guest');
fs.mkdirSync(guestDirectory, { recursive: true });
// Missing configuration produces an unavailable frame, never the shared widget.
fs.writeFileSync(path.join(guestDirectory, 'index.html'), template.replace('%SITE_KEY%', guestKey));
