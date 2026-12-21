# Dewar's School — Management Portal

Staff portal for Dewar's School (*Truth & Virtue*): admissions and student records,
classes and subjects, attendance, results and report cards, timetables, fees and
billing, staff accounts, HR letters and parent messaging.

Built with TanStack Start (React 19, Vite), Tailwind CSS 4 and Supabase. Deploys to
Cloudflare Workers.

## Run locally

```bash
npm install
cp .env.example .env      # then fill in your Supabase values
npm run dev               # http://localhost:8080
```

## Build and deploy

```bash
npm run build
npx wrangler deploy
npx wrangler secret put ANTHROPIC_API_KEY
```

`SUPABASE_SERVICE_ROLE_KEY` is optional. Without it, adding, resetting and removing
staff accounts go through admin-only database functions instead.

## Results and report cards

1. **Weekly assessment.** Teachers record a score for every student each week. The
   average of the weeks becomes the class assessment (out of 40) automatically.
2. **Exam scores.** At the end of term teachers enter exam scores (out of 60) and
   submit the subject to the administrator.
3. **Review & approve.** The administrator checks each subject, then approves it or
   returns it to the teacher. Approved results are locked.
4. **Send to parents.** One button sends every eligible student's report card to the
   parent's email and WhatsApp. Students who owe fees, whose results are not approved,
   or who have no parent contact are left out. Each parent gets a private link
   (`/report/<token>`) that shows the printable report card. The link stays on hold
   while any fees are owed.

### Sending setup (Cloudflare → Settings → Variables and secrets, type Secret)

| Secret | What it is |
| --- | --- |
| `RESEND_API_KEY` | API key from resend.com, for email |
| `RESULTS_EMAIL_FROM` | Sender, e.g. `Dewar's School <results@yourdomain.com>`. The domain must be verified in Resend |
| `WHATSAPP_TOKEN` | WhatsApp Business Cloud API access token (optional) |
| `WHATSAPP_PHONE_NUMBER_ID` | The sending number's ID from Meta (optional) |
| `WHATSAPP_TEMPLATE_NAME` | The approved message template's name, e.g. `report_card` (optional) |
| `WHATSAPP_TEMPLATE_LANG` | Template language code, default `en` (use `en_US` if that is what Meta shows) |

Every parent receives their own child's report card **as a PDF**, on the WhatsApp number
saved on that student. The administrator's browser builds the PDFs and stores them in the
`report-cards` storage folder (migration `20261222120000_report_card_pdfs.sql`); emails get
the same PDF attached. With the WhatsApp secrets set, all messages go out at the same time
when the administrator presses Send.

The template (WhatsApp Manager → Message templates → Create, category **Utility**):

- **Header:** Document
- **Body:** `Dear Parent, please find attached {{1}}'s report card for {{2}} from Dewar's School. {{3}}. You can also view it online: {{4}}`
  - `{{1}}` student name, `{{2}}` term, `{{3}}` average and class position, `{{4}}` report link

Without the WhatsApp secrets, the portal lists each parent with a **Send PDF** button
(on a phone it opens the share sheet with the PDF attached: choose WhatsApp, then the
parent) or, on a computer, a ready-made WhatsApp message with a link to the PDF.

## Database

SQL migrations are in `supabase/migrations/`. Apply them with the Supabase CLI
(`supabase db push`) or paste them into the SQL editor in order. Every migration is
safe to run more than once.

## Design

The interface uses one brand colour taken from the school crest (royal blue), warm
paper neutrals, Source Serif 4 for headings and Public Sans for text. Tokens live in
`src/styles.css`; the app shell (sidebar, breadcrumb, page header, `Panel`) is in
`src/components/`.

## Timetable

Super administrators and administrators can press **Create timetable automatically**
(on the Access Control page or the Timetable page) once teachers have been assigned
their classes and subjects. The builder never books a teacher in two classes at the
same time and never gives a class two lessons at once; the database refuses clashes as
well (migration `20261221180000_timetable_no_clashes.sql`). Teachers see their own week
under Timetable.
