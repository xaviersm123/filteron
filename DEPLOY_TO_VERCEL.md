# Deploying Filter App to Vercel (Free Tier)

This guide will help you deploy your Shopify App for free using **Vercel** (for hosting) and **Neon** (for the database).

## Prerequisites
1.  A **GitHub** account (to store your code).
2.  A **Vercel** account (vercel.com) - Login with GitHub.
3.  A **Neon** account (neon.tech) - Login with GitHub.

---

## Step 1: Database Setup (Neon)
Since Vercel is "serverless", we can't use the local SQLite file. we need a cloud database.

1.  Go to [Neon Console](https://console.neon.tech/).
2.  Create a new Project (e.g., "shopify-filter-app").
3.  It will show you a **Connection String** (looks like `postgres://...`).
4.  **Copy this string**. You will need it later.

---

## Step 2: Push Code to GitHub
If you haven't already:
1.  Create a new repository on GitHub.
2.  Push your code to it.
    ```bash
    git add .
    git commit -m "Ready for deploy"
    git push
    ```

---

## Step 3: Deploy to Vercel
1.  Go to your [Vercel Dashboard](https://vercel.com/dashboard).
2.  Click **"Add New..."** -> **"Project"**.
3.  Import your `filter-app` repository.
4.  **Configure Project**:
    *   **Framework Preset**: Remix (should be auto-detected).
    *   **Root Directory**: `filter-app` (IMPORTANT: Since your app is in a subfolder `filter-app`, you must select it. If your repo *is* the `filter-app` folder, leave as `./`).
    *   **Environment Variables**: You need to add these:

    | Name | Value |
    |------|-------|
    | `SHOPIFY_API_KEY` | (From Shopify Partners Dashboard > Client ID) |
    | `SHOPIFY_API_SECRET` | (From Shopify Partners Dashboard > Client secret) |
    | `SCOPES` | `write_products,read_products` (or whatever you used) |
    | `SHOPIFY_APP_URL` | `https://your-project-name.vercel.app` (You'll get this after first deploy, or you can guess it. For now, put a placeholder or leave empty and update later). |
    | `DATABASE_URL` | The **Neon Connection String** from Step 1. |

5.  Click **Deploy**.

---

## Step 4: Final Configuration
1.  **Get your Vercel URL**: Once deployed, Vercel gives you a domain (e.g., `https://filter-app-xyz.vercel.app`).
2.  **Update Shopify Partners Dashboard**:
    *   Go to **App Setup**.
    *   **App URL**: paste your Vercel URL.
    *   **Allowed Redirection URL(s)**:
        *   `https://[YOUR-VERCEL-URL]/auth/callback`
        *   `https://[YOUR-VERCEL-URL]/auth/shopify/callback`
        *   `https://[YOUR-VERCEL-URL]/api/auth/callback` (just to be safe, usually first one is enough).
3.  **Update Environment Variable**:
    *   Go back to Vercel > Settings > Environment Variables.
    *   Update `SHOPIFY_APP_URL` to match your actual Vercel URL.
    *   **Redeploy** (Go to Deployments > Redeploy) to apply the change.

## Step 5: Database Migration
Your database is empty. You need to create the tables.
You can run this from your local computer:

1.  In your `filter-app` folder, create a `.env` file (if not exists) and set:
    ```
    DATABASE_URL="postgres://..." (Your Neon string)
    ```
2.  Run the migration command:
    ```bash
    npx prisma migrate deploy
    ```
    *This connects to Neon and creates the Session table.*

---
Your app is now live! 🚀
