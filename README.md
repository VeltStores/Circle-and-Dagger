# The Dagger's Ball: launch guide

## 1. Supabase (guest list and seats)
1. Create a project at supabase.com.
2. Open **SQL Editor**, paste all of `supabase/schema.sql`, and run it once.
3. If you ran an earlier copy of the file, run the whole file again: it is safe to rerun and adds the newer lookups.
4. From the project's API settings, copy the project URL and the **secret** key (`sb_secret_...` or the older `service_role`). Never use the secret key in a web page.

## 2. Paystack
1. Copy your **test** secret key (`sk_test_...`) from Settings > API Keys & Webhooks.
2. Going live needs an activated Paystack business. Start that now, as approval is outside your control.

## 3. Vercel
1. Upload the contents of this `website` folder to a **private** GitHub repository and import it at vercel.com.
2. Add the variables listed in `.env.example` under Settings > Environment Variables. Enter them there yourself and do not send them to anyone.
3. Deploy, then set `SITE_URL` to the final address and redeploy.
4. In Paystack, set the webhook URL to `https://YOUR-ADDRESS/api/webhook`. Test and live mode each have their own.
5. If the address ever changes from `https://circle-and-dagger.vercel.app`, update the `og:` and `canonical` lines in `public/index.html` so WhatsApp still shows the poster.

## 4. Test before selling
- Buy two seats with a Paystack test card. Confirm the ticket opens and both guests appear in Supabase > `tickets`.
- Pay again but close the browser straight after. The order should still become `paid` through the webhook.
- Scan a ticket with a phone, enter the door PIN, admit the guest, then scan again. It should say **Already used**.
- Delete the test rows: first `tickets`, then `orders`.
- Switch `PAYSTACK_SECRET_KEY` to the live key, set the live webhook, redeploy, and make one real purchase.

## Running the event
- **Venue:** set `EVENT_VENUE` in Vercel and redeploy. It appears on every paid ticket, including ones already sold. The time (doors 3pm, game 4pm) is already on tickets; `EVENT_TIME` overrides it.
- **Sales dashboard:** open `/admin` and enter `ADMIN_PIN`. It shows seats sold, money in, people mid-checkout, check-ins, districts, daily sales, searchable guest and order lists, a guest-list download, refund alerts, and people who didn't finish paying, with WhatsApp follow-up links. Keep `ADMIN_PIN` different from `DOOR_PIN`: the dashboard shows buyers' phone numbers and emails.
- **Raw data:** Supabase > Table Editor > `tickets` and `orders`.
- **Door:** staff scan the QR code with a phone camera, or open `/door`.
- **Refunds:** an order marked `oversold` was paid after its hold lapsed and no seats remained. Refund it in Paystack. Refunding a seated guest does not free the seat: also delete their rows in `tickets`.
- **Sales close** online at 4pm on 26 December, when the game starts (`SALES_CLOSE` in `lib/server.js`).
- **Getting tickets to guests:** with no domain, there are no ticket emails. Buyers save tickets to their own WhatsApp from the ticket page, forward each guest their own ticket, and can recover lost tickets at `/ticket` with their email and number. Paystack still emails every buyer a receipt.

## Changing things
- Support WhatsApp number, event time, countdown and district text: `public/config.js`
- Price: `TICKET_KOBO` in `lib/server.js` (what is charged), `PRICE` in `public/config.js`, and the ₦20,000 text in `public/index.html`

## Local demo
Uses pretend payments, so no accounts are needed. With Node 20 or newer: `node dev/demo-server.mjs`, then open http://localhost:4173. The demo door PIN is `demo-door` and the demo admin PIN is `demo-admin`.

## Security

- **Attempt limits** (per device, stored in the `attempts` table): 5 wrong admin PINs per 30 minutes, 10 wrong door PINs per 15 minutes, 6 checkouts per 15 minutes (stops one device holding every seat), 10 lost-ticket searches per 15 minutes. Correct PINs never count. If you lock yourself out of `/admin`, wait 30 minutes or switch between Wi-Fi and mobile data.
- **Browser protections** in `vercel.json`: no framing of any page, and a strict content policy on `/ticket`, `/door` and `/admin` that allows scripts only from this site and the pinned QR library.
- **Keys** live only in Vercel environment variables, never in this repository. The database is reachable only through the server's secret key.
- **Your accounts:** turn on two-factor sign-in for GitHub, Vercel, Supabase and Paystack. Use long passphrases for `ADMIN_PIN` and `DOOR_PIN`, and change `DOOR_PIN` after the event.

