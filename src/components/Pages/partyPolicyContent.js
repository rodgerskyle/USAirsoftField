const contact = '<a href="tel:+15303651000">(530) 365-1000</a> or <a href="mailto:support@usairsoft.com">support@usairsoft.com</a>';

const privacy = {
  title: 'Privacy Policy',
  description: 'How US Airsoft World uses your reservation details and permission to send your party organizer checklist.',
  body: `
    <p>US Airsoft, Inc. operates US Airsoft World (USAW). This policy covers the text you can request when you book a party and the information we use to send it.</p>
    <h2>Information we use</h2>
    <p>We use the organizer’s name, mobile number and reservation details to send the right person a private checklist for the right party. When you agree to receive the text, staff record your permission in the reservation notes. We keep a sending record to help staff check whether the text was sent and avoid sending it twice.</p>
    <h2>How your number is shared</h2>
    <p>Our messaging provider and mobile carriers process the phone number and text to deliver your checklist. We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes.</p>
    <h2>Your choices</h2>
    <p>You can book a party without receiving the text. To stop texts, reply <strong>STOP</strong>. If your number is incorrect or you have a privacy question, contact the field at ${contact}.</p>
    <p>Read the <a href="/terms">Terms &amp; Conditions</a> for the party organizer text.</p>`,
};

const terms = {
  title: 'Terms & Conditions',
  description: 'SMS terms for the private party organizer checklist from US Airsoft World, including message frequency, help and opt-out instructions.',
  body: `
    <p>These terms cover the party organizer text offered by US Airsoft, Inc., which operates US Airsoft World (USAW).</p>
    <h2>SMS Terms</h2>
    <p>When you book a party by phone or in person, staff will ask if you want your private organizer checklist by text. If you say yes, USAW sends one checklist text for that reservation to the mobile number you confirm. You can book without receiving a text.</p>
    <p>Use your checklist to add players and share individual guest check-in links. Keep the organizer link private. Each guest should receive only their own guest link.</p>
    <h2>Message rates and delivery</h2>
    <p>Message and data rates may apply. Carriers are not liable for delayed or undelivered messages.</p>
    <h2>Stopping texts and getting help</h2>
    <p><strong>Reply STOP to opt out.</strong> Your reservation stays in place.</p>
    <p><strong>Reply HELP for help.</strong> You can also reach field staff at ${contact}.</p>
    <p>Our <a href="/privacy">Privacy Policy</a> explains how we use your phone number and SMS consent.</p>`,
};

// The website and the static, script-free pages use the same authored copy.
module.exports = { privacy, terms };
