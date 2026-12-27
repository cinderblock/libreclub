# Set up LibreClub for your club

This puts your own copy of LibreClub online, on your own Cloudflare account and your own domain. Nobody else can see your data, including us. You'll copy and paste a few commands, but you don't need to write any code.

## What you need

- **A domain**, such as `example.com`, that [uses Cloudflare for its DNS](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/). LibreClub can live at an address under it, such as `app.example.com`, so a website you already have stays as it is.
- **A Cloudflare account on the [Workers Paid plan](https://developers.cloudflare.com/workers/platform/pricing/).** Without it, Cloudflare only delivers email to addresses you've confirmed one by one, so your members couldn't sign in.
- **A computer** with [Git](https://git-scm.com/downloads), [Bun](https://bun.sh), and [Node](https://nodejs.org) 26 or later.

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

Pick the region closest to your club: `wnam` (western North America), `enam` (eastern North America), `weur` (western Europe), `eeur` (eastern Europe), `apac` (Asia), or `oc` (Australia and New Zealand). It can't be changed later.

```sh
bunx cf d1 create --name libreclub --primary-location-hint wnam
```

The answer includes an ID made of letters, numbers, and dashes. You need it in step 6.

## 5. Create the picture storage

This holds your club's logo. Use the same region.

```sh
bunx cf r2 buckets create --name libreclub-media --location-hint wnam
```

If Cloudflare says R2 isn't turned on, open [R2](https://dash.cloudflare.com/?to=/:account/r2/overview) in the dashboard once to turn it on, then try again.

## 6. Fill in your club's settings

```sh
cp club.env.example club.env
```

Open `club.env` in a text editor. Each line is explained there. Two matter most:

- **`passkeyDomain`** should be the shortest domain you own, such as `example.com`, even if the site is at `app.example.com`. Changing it later makes everyone set up signing in again.
- **`MODULES=gym`** adds daily workouts, leaderboards, and personal records. Leave it empty if your club isn't that kind. You can turn it on later.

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
3. Under **Weekly**, add your schedule.
4. Under **Members**, add your staff, then your members. They sign in with the address you enter.

## Notifications

There's nothing to set up. Members choose what they hear about on the **Me** page. On an iPhone, notifications only work after adding the site to the Home Screen: in Safari, tap **Share**, then **Add to Home Screen**.

## Update to a new version

```sh
git pull
bun install
bun run deploy
```

Run the first two from anywhere in the `libreclub` folder, and the last from `packages/base`. Your data stays as it is.

## If something goes wrong

- **An update broke something.** In the Cloudflare dashboard, open **Workers & Pages**, then **libreclub**, then **Deployments**, and roll back to the version before.
- **Data was lost or changed by mistake.** Cloudflare keeps the last 30 days of your database, and can [restore it to any minute](https://developers.cloudflare.com/d1/reference/time-travel/). Anything added after that minute is lost.
- **No sign-in email arrives.** Look in the spam folder, then in the **Activity log** under [Email Sending](https://dash.cloudflare.com/?to=/:account/email-service/sending).
- **Anything else.** [Open an issue](https://github.com/cinderblock/libreclub/issues). Leave out members' names and anything from `club.env`.

## Leave

Everything is in your own account, so there's nobody to ask. To take your data with you, [export the database](https://developers.cloudflare.com/d1/best-practices/import-export-data/) to a file that other software can read.
