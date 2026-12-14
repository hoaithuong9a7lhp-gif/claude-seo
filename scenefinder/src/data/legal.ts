/**
 * Legal / trust page copy. These are plain-language TEMPLATES written for the MVP.
 * They must be reviewed by the operator (and ideally a lawyer) before launch:
 * fill in the operating entity, contact e-mail and governing law.
 */
export interface LegalPage { title: string; description: string; html: string }
const contact = (email: string) => (email ? `<a href="mailto:${email}">${email}</a>` : 'the address on our <a href="/contact">contact page</a>');

export const legalPages = (email: string): Record<string, LegalPage> => ({
  about: {
    title: 'About SceneFinder',
    description: 'What SceneFinder is, what it is not, and how the guide is put together.',
    html: `<p>SceneFinder is a movie discovery and streaming guide. If you saw a scene online and want to know which movie it is from, what was going on in it and where you can watch the whole film legally, that is what this site is for.</p>
<h2>What we do</h2><ul><li>Identify the movie behind widely shared scenes and explain the scene in context.</li><li>Point you to legal places to watch, and say clearly when we have not verified availability.</li><li>Suggest similar films, with the reason for each suggestion.</li></ul>
<h2>What we don't do</h2><ul><li>We do not host, stream or link to unauthorised copies of films or episodes.</li><li>We do not publish review scores or ratings of our own, and we do not invent them.</li><li>We do not show prices we cannot verify.</li></ul>
<h2>How the guide is written</h2><p>Scene explanations, summaries and collection notes are original editorial text. Where availability information is shown, the page states when it was last checked. If you spot a mistake, please tell us via ${contact(email)}.</p>
<h2>How we make money</h2><p>Some links to retailers are affiliate links. See our <a href="/affiliate-disclosure">affiliate disclosure</a>.</p>`,
  },
  contact: {
    title: 'Contact',
    description: 'How to reach SceneFinder about corrections, copyright or anything else.',
    html: `<p>Corrections, availability errors, rights questions and general feedback are all welcome.</p>
<p>${email ? `E-mail: ${contact(email)}` : 'A contact e-mail address will be published here before launch.'}</p>
<p>For copyright notices, please include the details listed in our <a href="/copyright">copyright policy</a> so we can act quickly.</p>`,
  },
  privacy: {
    title: 'Privacy Policy',
    description: 'What SceneFinder collects, what it does not, and your choices.',
    html: `<p>We designed SceneFinder to work without accounts and without advertising cookies.</p>
<h2>What we collect</h2><ul><li><strong>Usage events.</strong> Page views, scroll depth and clicks on "where to watch" links, with the page address, approximate country (from your network, provided by our hosting provider), device type, the referring site and campaign parameters in the link you followed.</li><li><strong>A daily visitor code.</strong> To count visitors we compute a one-way hash from your IP address, browser type and a secret that changes every day. We do not store your IP address, and the code cannot be linked from one day to the next.</li></ul>
<h2>What we don't collect</h2><ul><li>No account, name or e-mail is required to use the site.</li><li>We set no tracking cookies. Your watchlist and theme choice are kept in your own browser's storage and are never sent to us.</li></ul>
<h2>Third parties</h2><p>When you follow a link to a retailer or streaming service, that company's own privacy policy applies. Affiliate links tell the retailer that you arrived from SceneFinder. Our hosting provider, Cloudflare, processes requests on our behalf.</p>
<h2>Your choices</h2><p>You can clear your watchlist by clearing site data in your browser. To ask about or object to our processing of usage data, contact us via ${contact(email)}.</p>
<h2>Changes</h2><p>If we add advertising or accounts in future, this policy will be updated before those features go live.</p>`,
  },
  terms: {
    title: 'Terms of Use',
    description: 'The terms that apply when you use SceneFinder.',
    html: `<p>By using SceneFinder you agree to these terms.</p>
<h2>The service</h2><p>SceneFinder provides information about films: descriptions, cast information, scene explanations and pointers to third-party services. It is provided "as is". Streaming catalogues change frequently; always confirm availability and price on the service itself before you subscribe, rent or buy.</p>
<h2>Third-party services</h2><p>Links take you to services we do not control. Your purchases and subscriptions are between you and that service.</p>
<h2>Acceptable use</h2><p>Do not scrape the site at a rate that disrupts it, attempt to interfere with its operation, or misrepresent our content as your own.</p>
<h2>Intellectual property</h2><p>Film titles, names and trademarks belong to their respective owners and are used for identification only. Our editorial text is © SceneFinder.</p>
<h2>Liability</h2><p>To the extent permitted by law, SceneFinder is not liable for losses arising from reliance on information on this site.</p>`,
  },
  'affiliate-disclosure': {
    title: 'Affiliate Disclosure',
    description: 'How SceneFinder earns money from some links, in plain language.',
    html: `<p><strong>As an Amazon Associate I earn from qualifying purchases.</strong></p>
<p>Some links on SceneFinder are affiliate links. They are marked <em>(paid link)</em> next to the link. If you click one and then buy or sign up for something, we may earn a commission from the retailer. It does not change the price you pay.</p>
<h2>What this does and doesn't affect</h2><ul><li>We do not accept payment to say a film is available somewhere, and we never present a search link as confirmation that a film is available.</li><li>Editorial descriptions and collections are not paid placements.</li><li>We do not display retailer prices; check the price on the retailer's own page.</li></ul>
<p>Links to services marked without <em>(paid link)</em> are ordinary links and earn us nothing.</p>`,
  },
  copyright: {
    title: 'Copyright Policy',
    description: 'How SceneFinder handles copyright and how to send a notice.',
    html: `<p>SceneFinder does not host or stream films, episodes or clips. Pages contain original text about films, plus factual information such as titles, release years and cast.</p>
<h2>Images</h2><p>Where we do not hold a licence for artwork we show a plain title card instead of a poster.</p>
<h2>Sending a notice</h2><p>If you believe material on this site infringes your copyright, send a notice to ${contact(email)} including: the work concerned; the exact page address; your contact details; a statement that you have a good-faith belief the use is not authorised; and a statement that the information is accurate and that you are the rights holder or authorised to act for them. We review notices promptly and remove material where appropriate.</p>`,
  },
});
