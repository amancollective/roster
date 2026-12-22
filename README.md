<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/roster-logo-on-dark.svg">
    <img src="assets/brand/roster-logo.svg" alt="Roster" width="280">
  </picture>
</p>

<p align="center"><b>A CRM that's already set up for how you sell.</b><br>Roster is a small CRM for coaches, marketing agencies and consultants. It gives you landing pages where people book a call, a pipeline, follow-up emails and texts that go by themselves, and reports on where your leads come from. You host it.</p>

<p align="center">
  <a href="https://amancollective.github.io/roster/app/"><b>Try the demo</b></a> ·
  <a href="#install-it">Install it</a> ·
  <a href="#follow-ups">Follow-ups</a> ·
  <a href="#email-and-texts">Email and texts</a>
</p>

![Roster's pipeline for a coaching business: columns for Enquiry, Discovery call, Programme offer, Enrolled and Not now, with leads in each, and figures above: 11 people in the pipeline, 2 calls booked, and 3.2% of visitors sending the form.](docs/example.png)

## What it does

Most CRMs hand you an empty database and a week of setup. Roster asks what kind of business you run (coaching, a marketing agency or consulting) and sets up the rest:

1. **A pipeline** with stages that fit, such as Enquiry, Discovery call, Programme offer, Enrolled and Not now. Each stage is open, booked, won or lost, and you can rename, add or remove them.
2. **A booking page** at `/p/book`. People leave their name and email and pick a free time for a call. You can add more pages, with or without booking.
3. **Follow-ups** that go by themselves: a nudge to people who enquired but didn't book, a welcome email when someone books, a reminder text the day before the call, and a nudge after you send a proposal. Each one is written for that kind of business, and you can change the words and timing.
4. **Reports**: leads, booked calls, wins and losses by source and by month, and how many visitors to each page send the form.

**Where the leads come from.** Roster's lead finding is your own pages: share `https://<your Roster>/p/book` in your bio, ads, emails and posts, and add `?utm_source=instagram` (or `?ref=podcast`, or any name) to each link to see which brings clients. You can also add people by hand and import a CSV from a spreadsheet, a sign-up sheet or another CRM. Roster doesn't scrape websites or buy lists.

**It writes in your name, so it's polite.** Follow-up emails go only to people who asked to hear from you: people who sent your form, or contacts you've marked as having agreed. Every email ends with a link that stops them in one click, and has the headers that let mail apps show an unsubscribe button. Texts go only to people who ticked the box on your page (a typed-in number isn't consent), and a STOP reply ends them. A follow-up that's more than two days late, say because the server was off, is skipped instead of sent. Pausing a contact holds their follow-ups.

**Booking.** Roster offers only times inside your hours, with the gap you choose between calls, the notice you need, and up to the number of days ahead you set. Booked calls block their time. Add your calendar's secret iCal address and its busy times are blocked too. Subscribe to Roster's own calendar feed to see bookings in your calendar app. It doesn't make video-call links; put yours in the welcome email.

**Tested how.** Bookings, follow-ups, consent, unsubscribing, CSV import and the public pages are tested in [test/](test/), with email and texts captured instead of sent. The Twilio request is tested against the shape in Twilio's documentation. **It hasn't been run against a real mail server or Twilio account yet.** Send yourself a test booking first, and please [open an issue](https://github.com/amancollective/roster/issues) with what you find.

[Try the demo](https://amancollective.github.io/roster/app/). It runs the real code in your browser, with a made-up coaching business. Move people through the pipeline, book a call from the page preview, run the follow-ups and read what would have gone in Messages. Nothing is sent.

## Follow-ups

A follow-up goes at a set time after someone **enters a stage**, or a set time **before (or after) their booked call**. These are what each setup starts with:

| Setup | Follow-ups |
| --- | --- |
| **Coaching** | 24 hours after an enquiry with no booking: an email with the booking link. On booking: a welcome email. 24 hours before the call: a reminder text. On the programme offer: the details by email, then a text 4 days later. |
| **Marketing agency** | 24 hours after a lead: an email with the booking link. On booking: a welcome email asking for their numbers. 24 hours before: a reminder text. After the proposal: an email at 3 days and a text at 7. |
| **Consulting** | 24 hours after an enquiry: an email with the booking link. On booking: a welcome email. 24 hours before: a reminder text. 5 days after the statement of work: a check-in email. |

Words in braces are filled in: `{first_name}`, `{name}`, `{business}`, `{booking_link}`, `{call_time}` and `{signature}`. Every text must say how to stop them, such as "Reply STOP to stop texts." Roster checks for due follow-ups every 5 minutes, and sends the welcome email as soon as someone books.

## Install it

You need [Node.js](https://nodejs.org) 22 or newer. Roster has no other dependencies.

**To try it on your own computer:**

```bash
git clone https://github.com/amancollective/roster.git
cd roster
npm start
```

Open [http://localhost:8080](http://localhost:8080). Without a password, the dashboard only answers on that computer.

**On Render:** fork this repository, then in [Render](https://render.com) choose **New**, then **Blueprint**, and pick your fork. Set `ROSTER_PUBLIC_URL` to the address Render gives you (or your own domain). Your contacts and bookings are kept on a disk, which needs one of Render's paid plans. Sign in with the `ROSTER_PASSWORD` that Render made for you, under **Environment**.

**With Docker:**

```bash
docker build -t roster .
docker run -d -p 8080:8080 -v roster-data:/data \
  -e ROSTER_PASSWORD='choose-a-long-password' \
  -e ROSTER_PUBLIC_URL='https://clients.yourbusiness.com' \
  roster
```

Put it on `https` behind your usual proxy (set `ROSTER_TRUST_PROXY=1` if the proxy is on another machine). Your pages must be reachable from the internet; the dashboard is behind your password.

## Email and texts

**Email.** Under **Settings**, enter your mail provider's SMTP server, port (465 or 587), user name and password, and the from address, such as `Jo at Brightpath <jo@brightpath.example>`. With Gmail or Outlook, make an app password. Emails come from your own account, so they land like any email you send. Set up SPF and DKIM for your domain as your provider describes.

**Texts (optional).** Enter your [Twilio](https://www.twilio.com) account SID, auth token and a number (or a messaging service SID). In the US and Canada, register for business texting (A2P 10DLC) in Twilio first, or carriers may block your texts. Twilio handles STOP replies, and Roster marks that person so it doesn't try again.

Until email (or texts) is set up, follow-ups wait, and the pipeline says how many.

**Check the rules where you are.** Laws on business email and texts (such as CAN-SPAM, Canada's CASL, GDPR and the TCPA) differ by country. Roster's consent and unsubscribe handling helps, but whether your messages are allowed depends on who you send them to and what you say.

## Settings

| Setting | What it does |
| --- | --- |
| `ROSTER_PASSWORD` | Your dashboard password. Needed on any server. Without it, the dashboard only answers on the computer Roster runs on. |
| `ROSTER_PUBLIC_URL` | The `https` address of Roster, for the booking link and the stop link in emails. |
| `ROSTER_SECRET` | Optional. Encrypts passwords and tokens and signs sign-ins. Set a long random value; without it Roster makes one and keeps it in the data folder. |
| `ROSTER_DATA_DIR` | Where your contacts are kept. Default `./data`. |
| `ROSTER_TRUST_PROXY` | Set to `1` behind a proxy such as Render's. |
| `PORT`, `HOST` | Where to listen. Default `127.0.0.1:8080`; use `HOST=0.0.0.0` on a server. |

**What's kept.** In the data folder, `roster.json` holds your contacts, notes, bookings, pages, follow-ups and the messages sent, with your mail password, Twilio token and calendar address encrypted. It's personal information about other people, so keep the folder private and back it up.

## Making changes

```bash
npm test        # bookings, follow-ups, consent and the public pages
npm run build   # copy src/ into the demo after you change it
```

See [CONTRIBUTING.md](CONTRIBUTING.md). New setups for other kinds of business go in [src/templates.js](src/templates.js).

## Want help?

Roster is made by **Aman Dudeja**. If you'd like it set up for your business, with pages and follow-ups that fit how you sell, get in touch at **[amandudeja.com](https://amandudeja.com)**.

## Licence

Roster is released under the [GNU Affero General Public Licence, version 3](LICENSE). If you offer a changed version to others as a service, you must share your changes under the same licence.

The fonts are under the SIL Open Font Licence (see [site/fonts](site/fonts/README.md)). The demo's business, people and numbers are made up. Twilio is a trademark of its owner; Roster isn't made by Twilio or connected with it. The Roster name and logo identify this project; see [docs/brand.md](docs/brand.md) for how to use them.

## Contributing

Bug reports, ideas and fixes are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).
