#!/usr/bin/env node
/**
 * Owner-side upkeep of the members' area, run by .github/workflows/members.yml:
 *   node scripts/members-admin.js rules    publish firestore.rules to the Firebase project
 *   node scripts/members-admin.js admins   make the people in the MEMBERS_ADMINS secret the administrators
 * Needs the FIREBASE_SERVICE_ACCOUNT secret. Without it there is nothing to do yet, and it says so.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serviceAccount, accessToken, deployRules, adminEmails, syncAdmins } from './lib/firebase-admin.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jobs = process.argv.slice(2);
const sa = serviceAccount(process.env.FIREBASE_SERVICE_ACCOUNT);
if (!sa) {
  console.log(process.env.FIREBASE_SERVICE_ACCOUNT ? '✗ FIREBASE_SERVICE_ACCOUNT is set but is not the key file Firebase downloads. Paste the whole file.' : 'The FIREBASE_SERVICE_ACCOUNT secret is not set yet, so there is nothing to do.');
  process.exit(process.env.FIREBASE_SERVICE_ACCOUNT ? 1 : 0);
}
try {
  const token = await accessToken(sa);
  if (jobs.includes('rules')) {
    const id = await deployRules(sa, await readFile(path.join(ROOT, 'firestore.rules'), 'utf8'), { token });
    console.log(`✓ Access rules published (ruleset ${id.slice(0, 8)}…)`);
  }
  if (jobs.includes('admins')) {
    const emails = adminEmails(process.env.MEMBERS_ADMINS);
    if (!process.env.MEMBERS_ADMINS) console.log('The MEMBERS_ADMINS secret is not set, so the administrators are left as they are.');
    else {
      const r = await syncAdmins(sa, emails, { token });
      console.log(`✓ Administrators: ${r.admins} of the ${r.listed} listed (${r.added} added, ${r.removed} removed)`);
      if (r.waiting) console.log(`  ${r.waiting} listed address(es) have not signed in to the members' area yet. Run this again after they have.`);
    }
  }
} catch (err) {
  console.log(`✗ ${err.message}`);
  process.exit(1);
}
