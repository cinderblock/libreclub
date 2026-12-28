# Set up LibreClub for your club

This puts your own copy of LibreClub online, on your own Cloudflare account and your own domain. Nobody else can see your data, including us. You'll copy and paste a few commands, but you don't need to write any code.

## What you need

- **A domain**, such as `example.com`, that [uses Cloudflare for its DNS](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/). LibreClub can live at an address under it, such as `app.example.com`, so a website you already have stays as it is.
- **A Cloudflare account on the [Workers Paid plan](https://developers.cloudflare.com/workers/platform/pricing/).** Without it, Cloudflare only delivers email to addresses you've confirmed one by one, so your members couldn't sign in.
- **A computer** with [Git](https://git-scm.com/downloads), [Bun](https://bun.sh), and [Node](https://nodejs.org) 26 or later.

You type the commands in **Terminal** on a Mac or Linux, or **PowerShell** on Windows. If it was open while you installed those three, close it and open it again so it finds them.

## 1. Get LibreClub

```sh
git clone https://github.com/cinderblock/libreclub.git
cd libreclub
bun install
cd packages/base
```

Run every command below from this `packages/base` folder.

## 2. Sign in to Cloudflare

```sh
bunx cf auth login
```

Your browser opens and asks you to approve it.

## 3. Let your domain send email

Sign-in links and notices are sent from your domain.

1. In the Cloudflare dashboard, open [Email Sending](https://dash.cloudflare.com/?to=/:account/email-service/sending).
2. Select **Onboard Domain** and pick your domain.
3. Select **Done**. It's usually ready within 15 minutes.

## 4. Create the database

Pick the region closest to your club: `wnam` (western North America), `enam` (eastern North America), `weur` (western Europe), `eeur` (eastern Europe), `apac` (Asia), or `oc` (Australia and New Zealand). It can't be changed later. Replace `wnam` with yours, here and in step 5.

```sh
bunx cf d1 create --name libreclub --primary-location-hint wnam
```

The answer includes a `uuid`, made of letters, numbers, and dashes. Copy it: you need it in step 6.

## 5. Create the picture storage

This holds your club's logo and the photos on its website. Use the same region as in step 4.

```sh
bunx cf r2 buckets create --name libreclub-media --location-hint wnam
```

If Cloudflare says R2 isn't turned on, open [R2](https://dash.cloudflare.com/?to=/:account/r2/overview) in the dashboard once to turn it on, then try again.

## 6. Fill in your club's settings

```sh
cp club.env.example club.env
```

Open `club.env` in a plain text editor, such as Notepad or VS Code. Word processors, and TextEdit on a Mac, can turn straight quotes into curly ones, which breaks the file. Make sure it's still called `club.env` after you save, not `club.env.txt`.

Each line is explained in the file. These matter most:

- **`PUBLIC_ORIGIN`** is the address people will open. Nothing else can be using it, such as a website or a DNS record you already have.
- **`EMAIL_FROM`** has to end in the domain from step 3. It doesn't need an inbox, but without one, replies go nowhere.
- **`passkeyDomain`** should be the shortest domain you own, such as `example.com`, even if the site is at `app.example.com`. Leave out `https://`. Changing it later makes everyone set up signing in again.
- **`MODULES`** turns on optional parts. `gym` adds daily workouts, leaderboards, and personal records. `training` lets members book time with a host. `assessments` keeps members' body measurements and shows how they change. For all three, write `MODULES=gym,training,assessments`. Leave it empty for none. You can turn them on later.

Keep a copy of this file somewhere safe, such as a password manager. Don't share it: `BETTER_AUTH_SECRET` would let someone sign in as anyone.

## 7. Put it online

Check everything first. This changes nothing:

```sh
bun run deploy --dry-run
```

Then do it for real:

```sh
bun run deploy
```

It creates the tables, puts the site online, and connects your address to it. The address can take a few minutes to start working the first time.

## 8. Become the owner

Open your site and sign in with the `OWNER_EMAIL` address. You'll get an email with a link. The first person to sign in with that address becomes the owner.

Then, on your phone or computer:

1. On the **Me** page, enter your name and add a passkey, so you don't need an email next time.
2. Under **Manage** and **Club settings**, set your club's name, logo, and color, and what you call your sessions and hosts, such as "classes" and "coaches".
3. Under **Weekly sessions**, add your schedule. The menu uses your own word for sessions.
4. Under **Members**, add your staff, then your members. They sign in with the address you enter. To set a member's weekly limit or paid-through date, select **Edit membership** next to their name. If you sell packs, define them under **Packs** first, then select **Give a pack** next to a member's name. Someone who only visits doesn't need to be added here: open what they're coming to on the schedule, and select **Add a visitor**.
5. If your club has no website, write one under **Website**, paste in your photos, then select **Publish**. Until you do, your address goes straight to the schedule.
6. If you turned on the gym module, add the lifts and workouts you track under **Exercises**, then write each day under **Workouts**. A workout can repeat for several weeks.
7. If you turned on the training module, each host who trains people opens **Manage** and **Training**, adds their hours, and turns on **Members can book training with me**.
8. If you turned on the assessments module, open **Manage** and **Assessments**, pick a member, and enter what your scale shows. If you have an InBody 380, use **Scan an InBody sheet** to read the QR code on its printed sheet instead of typing. Members can scan their own from **Me** and **My assessments**.

## Notifications

There's nothing to set up. Members choose what they hear about on the **Me** page. On an iPhone, notifications only work after adding the site to the Home Screen: in Safari, tap **Share**, then **Add to Home Screen**.

## Update to a new version

Open Terminal or PowerShell where you did step 1, then:

```sh
cd libreclub/packages/base
git pull
bun install
bun run deploy
```

Your data stays as it is.

## If something goes wrong

- **An update broke something.** In the Cloudflare dashboard, open **Workers & Pages**, then **libreclub**, then **Deployments**, and roll back to the version before.
- **Data was lost or changed by mistake.** Cloudflare keeps the last 30 days of your database, and can [restore it to any minute](https://developers.cloudflare.com/d1/reference/time-travel/). Anything added after that minute is lost.
- **No sign-in email arrives.** Look in the spam folder, then in the **Activity log** under [Email Sending](https://dash.cloudflare.com/?to=/:account/email-service/sending).
- **Anything else.** [Open an issue](https://github.com/cinderblock/libreclub/issues). Leave out members' names and anything from `club.env`.

## Leave

Everything is in your own account, so there's nobody to ask. To take your data with you, [export the database](https://developers.cloudflare.com/d1/best-practices/import-export-data/) to a file that other software can read.
