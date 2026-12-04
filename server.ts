import 'dotenv/config';
import crypto from 'crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import https from 'node:https';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import nodemailer from 'nodemailer';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type webpushType from 'web-push';
import type { EffectivePermissions } from './src/utils/rbac';
import {
  checkMemberRevocationStatus,
  fetchLiveServerMemberAccess,
  sanitizeParsedOfferByPermissions,
} from './src/server/rbacServerResolver';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof webpushType;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const UNAUTHORIZED_ACCESS_MESSAGE =
  'Brak dostępu do ADD Panel. Aplikacja jest przeznaczona wyłącznie dla autoryzowanych pracowników firmy ADD. Skontaktuj się z administratorem.';

// ============================================================================
// Server-Side Firebase ID Token Verification & Live Multi-Instance RBAC
// ============================================================================

export interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  signInProvider?: string;
}

export type PushDnsLookupFn = (
  hostname: string
) => Promise<Array<{ address: string; family: number }>>;

export type SendWebPushFn = (
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  options?: { agent?: any }
) => Promise<unknown>;

export type CheckEmailRevocationFn = (params: {
  idToken: string;
  email: string;
}) => Promise<'active' | 'revoked' | 'not_a_member' | 'unknown'>;

export interface ServerAppDeps {
  verifyToken?: (idToken: string) => Promise<VerifiedAuthUser | null>;
  resolveAccess?: typeof fetchLiveServerMemberAccess;
  projectId?: string;
  databaseId?: string;
  dnsLookup?: PushDnsLookupFn;
  sendWebPush?: SendWebPushFn;
  checkEmailRevocationStatus?: CheckEmailRevocationFn;
  milestoneDedupeStorePath?: string | null;
  resetStateForTests?: boolean;
}

interface AuthenticatedRequest extends express.Request {
  authUser?: VerifiedAuthUser;
  authMember?: EffectivePermissions;
  authRbacRevision?: number;
  authBearerToken?: string;
}

const BOOTSTRAPPED_ADMIN_EMAILS = new Set([
  'add.bohema@gmail.com',
  'inna.didenko46@gmail.com',
]);
const RESTRICT_GOOGLE_LOGIN_TO_BOOTSTRAPPED = true;

function loadFirebaseConfig(): { projectId: string; databaseId: string } {
  let projectId = process.env.FIREBASE_PROJECT_ID ? process.env.FIREBASE_PROJECT_ID.trim() : '';
  let databaseId = process.env.FIRESTORE_DATABASE_ID
    ? process.env.FIRESTORE_DATABASE_ID.trim()
    : '';
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      if (!projectId && parsed.projectId) projectId = String(parsed.projectId).trim();
      if (!databaseId && parsed.firestoreDatabaseId) {
        databaseId = String(parsed.firestoreDatabaseId).trim();
      }
    }
  } catch (err) {
    console.warn('Could not read firebase-applet-config.json:', err);
  }
  return {
    projectId,
    databaseId: databaseId || '(default)',
  };
}

const FIREBASE_CFG = loadFirebaseConfig();
const FIREBASE_PROJECT_ID = FIREBASE_CFG.projectId;
const FIRESTORE_DATABASE_ID = FIREBASE_CFG.databaseId;
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAtMs = 0;

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certsExpiresAtMs > now && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new Error(`Failed to fetch Firebase signing certs (${response.status})`);
  }

  const certs = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 300;

  cachedCerts = certs;
  certsExpiresAtMs = now + maxAgeSec * 1000;
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedAuthUser | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;

  const [headerSeg, payloadSeg, sigSeg] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    firebase?: {
      sign_in_provider?: string;
    };
  };

  try {
    header = decodeBase64UrlJson(headerSeg);
    payload = decodeBase64UrlJson(payloadSeg);
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0 ||
    payload.sub.length > 128 ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300 ||
    typeof payload.email !== 'string' ||
    !payload.email ||
    payload.email_verified !== true
  ) {
    return null;
  }

  let certs = await getGooglePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getGooglePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerSeg}.${payloadSeg}`);
  verifier.end();

  const signatureBuf = Buffer.from(sigSeg, 'base64url');
  const validSig = verifier.verify(certPem, signatureBuf);
  if (!validSig) return null;

  return {
    uid: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: true,
    signInProvider:
      typeof payload.firebase?.sign_in_provider === 'string'
        ? payload.firebase.sign_in_provider
        : undefined,
  };
}

const revokedUserIds = new Set<string>();
const revokedEmails = new Set<string>();

function purgePushSubscriptionsForUser(uid?: string, email?: string) {
  const cleanEmail = email?.trim().toLowerCase();
  for (const [endpoint, sub] of pushSubscriptions.entries()) {
    if ((uid && sub.userId === uid) || (cleanEmail && sub.userEmail === cleanEmail)) {
      pushSubscriptions.delete(endpoint);
    }
  }
}

function createRequireAuthenticatedUser(deps: ServerAppDeps = {}) {
  const verifyTokenFn = deps.verifyToken ?? verifyFirebaseIdToken;
  const resolveAccessFn = deps.resolveAccess ?? fetchLiveServerMemberAccess;
  const projectId = deps.projectId ?? FIREBASE_PROJECT_ID;
  const databaseId = deps.databaseId ?? FIRESTORE_DATABASE_ID;

  return async function requireAuthenticatedUser(
    req: AuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): Promise<void> {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        error: 'Wymagane uwierzytelnienie aktywnego pracownika ADD Panel.',
      });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || token.length > 8192) {
      res.status(401).json({ error: 'Nieprawidłowy token sesji.' });
      return;
    }

    try {
      const verified = await verifyTokenFn(token);
      if (!verified) {
        res.status(401).json({
          error: 'Sesja wygasła lub konto nie ma zweryfikowanego adresu e-mail. Zaloguj się ponownie.',
        });
        return;
      }

      const normalizedEmail = verified.email.toLowerCase();
      if (
        RESTRICT_GOOGLE_LOGIN_TO_BOOTSTRAPPED &&
        verified.signInProvider === 'google.com' &&
        !BOOTSTRAPPED_ADMIN_EMAILS.has(normalizedEmail)
      ) {
        revokedUserIds.add(verified.uid);
        revokedEmails.add(normalizedEmail);
        purgePushSubscriptionsForUser(verified.uid, normalizedEmail);
        res.status(403).json({
          error: UNAUTHORIZED_ACCESS_MESSAGE,
        });
        return;
      }

      // Always resolve caller doc + rbacConfig/roleMatrix live per request (zero cross-instance stale cache)
      const liveAccess = await resolveAccessFn({
        projectId,
        databaseId,
        idToken: token,
        uid: verified.uid,
        email: normalizedEmail,
        bootstrappedEmails: BOOTSTRAPPED_ADMIN_EMAILS,
      });

      if (!liveAccess) {
        revokedUserIds.add(verified.uid);
        revokedEmails.add(normalizedEmail);
        purgePushSubscriptionsForUser(verified.uid, normalizedEmail);
        res.status(403).json({
          error: UNAUTHORIZED_ACCESS_MESSAGE,
        });
        return;
      }

      revokedUserIds.delete(verified.uid);
      revokedEmails.delete(normalizedEmail);
      if (!liveAccess.permissions.modules.fleet.view) {
        purgePushSubscriptionsForUser(verified.uid, normalizedEmail);
      }

      req.authUser = verified;
      req.authMember = liveAccess.permissions;
      req.authRbacRevision = liveAccess.rbacRevision;
      req.authBearerToken = token;
      next();
    } catch (err) {
      console.error('Firebase token/member verification error:', err);
      res.status(401).json({
        error: 'Nie udało się zweryfikować uprawnień użytkownika. Odśwież stronę i spróbuj ponownie.',
      });
    }
  };
}

function requireMemberPermission(
  predicate: (member: EffectivePermissions) => boolean,
  errorMessage: string
) {
  return (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction): void => {
    if (!req.authMember || !predicate(req.authMember)) {
      res.status(403).json({ error: errorMessage });
      return;
    }
    next();
  };
}

function createUserRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (
    req: AuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): void => {
    const key = req.authUser?.uid || req.ip || 'anonymous';
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      if (buckets.size > 2000) {
        for (const [k, v] of buckets.entries()) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      res.status(429).json({
        error: 'Przekroczono chwilowy limit zapytań. Odczekaj chwilę i spróbuj ponownie.',
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

const aiRateLimiter = createUserRateLimiter(30, 10 * 60 * 1000);
const notifyRateLimiter = createUserRateLimiter(40, 10 * 60 * 1000);
const configRateLimiter = createUserRateLimiter(60, 10 * 60 * 1000);

function maskSupportEmailPii(raw: string): string {
  return raw
    // Mask 11-digit PESEL numbers standing alone
    .replace(/\b\d{11}\b/g, '[PESEL_UKRYTY]')
    // Mask Polish/international phone numbers (e.g. +48 600 123 456, 600-123-456, 22 668 64 80)
    .replace(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)\d{3}[\s.-]?\d{2,3}[\s.-]?\d{2,3}/g, (match) => {
      const digits = match.replace(/\D/g, '');
      // Preserve ISO dates (8 digits) and short numbers; mask 9-12 digit phone sequences
      if (digits.length >= 9 && digits.length <= 12) {
        return '[NR_TEL_UKRYTY]';
      }
      return match;
    });
}

// ============================================================================
// Web Push (VAPID) Setup
// ============================================================================

const vapidKeys =
  process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? {
        publicKey: process.env.VAPID_PUBLIC_KEY,
        privateKey: process.env.VAPID_PRIVATE_KEY,
      }
    : webpush.generateVAPIDKeys();

const vapidSubject = process.env.VAPID_SUBJECT || 'mailto:admin@add-firma.pl';

try {
  webpush.setVapidDetails(vapidSubject, vapidKeys.publicKey, vapidKeys.privateKey);
} catch (err) {
  console.warn('VAPID initialization warning:', err);
}

interface StoredSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userId?: string;
  userEmail?: string;
  userRole?: string;
  canAccessFleet: boolean;
  subscribedAt: string;
}

const pushSubscriptions = new Map<string, StoredSubscription>();

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const oct = Number(part);
    if (!Number.isInteger(oct) || oct < 0 || oct > 255) return null;
    num = (num << 8) | oct;
  }
  return num >>> 0;
}

function inCidr4(ipNum: number, baseStr: string, prefixLen: number): boolean {
  const baseNum = ipv4ToUint32(baseStr);
  if (baseNum === null) return true;
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (ipNum & mask) === (baseNum & mask);
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const n = ipv4ToUint32(ip);
  if (n === null) return true;
  return (
    inCidr4(n, '0.0.0.0', 8) ||
    inCidr4(n, '10.0.0.0', 8) ||
    inCidr4(n, '100.64.0.0', 10) ||
    inCidr4(n, '127.0.0.0', 8) ||
    inCidr4(n, '169.254.0.0', 16) ||
    inCidr4(n, '172.16.0.0', 12) ||
    inCidr4(n, '192.0.0.0', 24) ||
    inCidr4(n, '192.0.2.0', 24) ||
    inCidr4(n, '192.168.0.0', 16) ||
    inCidr4(n, '198.18.0.0', 15) ||
    inCidr4(n, '198.51.100.0', 24) ||
    inCidr4(n, '203.0.113.0', 24) ||
    inCidr4(n, '224.0.0.0', 4) ||
    inCidr4(n, '240.0.0.0', 4)
  );
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const cleaned = rawIp.trim().toLowerCase().split('%')[0];
  const ipVersion = net.isIP(cleaned);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(cleaned);
  }
  if (ipVersion !== 6) {
    return true;
  }

  // Exact unspecified / loopback
  if (cleaned === '::' || cleaned === '::1') return true;

  // IPv4-mapped IPv6 (dotted or hex form)
  if (cleaned.startsWith('::ffff:')) {
    const tail = cleaned.slice('::ffff:'.length);
    if (net.isIP(tail) === 4) {
      return isPrivateOrReservedIpv4(tail);
    }
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateOrReservedIpv4(v4);
    }
    return true;
  }

  const firstHextet = cleaned.split(':')[0] || '';
  const firstVal = parseInt(firstHextet, 16);
  if (Number.isNaN(firstVal)) return true;

  // Link-local fe80::/10, Unique local fc00::/7, Multicast ff00::/8, Documentation 2001:db8::/32
  if ((firstVal & 0xffc0) === 0xfe80) return true;
  if ((firstVal & 0xfe00) === 0xfc00) return true;
  if ((firstVal & 0xff00) === 0xff00) return true;
  if (cleaned.startsWith('2001:db8:')) return true;
  if (cleaned.startsWith('64:ff9b:')) return true;

  return false;
}

const BLOCKED_PUSH_HOSTNAMES = new Set([
  'localhost',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
]);

export async function validateSafePushEndpoint(
  rawEndpoint: unknown,
  dnsLookupFn: PushDnsLookupFn = (hostname) => dns.lookup(hostname, { all: true })
): Promise<{ ok: true; url: URL; verifiedIp: string } | { ok: false; reason: string }> {
  if (typeof rawEndpoint !== 'string' || rawEndpoint.length < 12 || rawEndpoint.length > 1000) {
    return { ok: false, reason: 'Nieprawidłowy adres endpointu Web Push.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawEndpoint);
  } catch {
    return { ok: false, reason: 'Nieprawidłowy format URL endpointu Web Push.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Endpoint Web Push musi używać szyfrowanego protokołu HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Endpoint Web Push nie może zawierać poświadczeń w adresie URL.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, reason: 'Endpoint Web Push musi korzystać ze standardowego portu HTTPS (443).' };
  }

  const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) {
    return { ok: false, reason: 'Brak nazwy hosta w endpoincie Web Push.' };
  }
  if (
    BLOCKED_PUSH_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain')
  ) {
    return { ok: false, reason: 'Niedozwolony wewnętrzny host dla subskrypcji Web Push.' };
  }

  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, reason: 'Niedozwolony prywatny lub lokalny adres IP dla Web Push.' };
    }
    return { ok: true, url: parsed, verifiedIp: host };
  }

  let verifiedIp = '';
  try {
    const resolved = await dnsLookupFn(host);
    if (!Array.isArray(resolved) || resolved.length === 0) {
      return { ok: false, reason: 'Nie udało się rozwiązać nazwy hosta Web Push.' };
    }
    for (const addr of resolved) {
      if (!addr?.address || isPrivateOrReservedIp(addr.address)) {
        return {
          ok: false,
          reason: 'Docelowy host Web Push rozwiązuje się do sieci prywatnej lub lokalnej.',
        };
      }
    }
    verifiedIp = resolved[0].address;
  } catch {
    return { ok: false, reason: 'Błąd weryfikacji DNS endpointu Web Push.' };
  }

  return { ok: true, url: parsed, verifiedIp };
}

// ============================================================================
// SMTP / Email Helper
// ============================================================================

function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildCorporateEmailHtml(params: {
  plateNumber: string;
  vehicleLabel: string;
  driverName: string;
  reminderTypeLabel: string;
  dueDate: string;
  urgencyLabel: string;
  message: string;
  currentMileage?: number;
  targetMileage?: number;
}): string {
  const formatServerKm = (val: number) =>
    `${Math.round(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0')} km`;
  const mileageBlock =
    params.targetMileage && params.currentMileage !== undefined
      ? `<tr>
          <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:#4B5563;font-size:13px;">Przebieg / Limit oleju</td>
          <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:#1D1E20;font-size:13px;font-weight:600;text-align:right;font-family:monospace;">
            ${formatServerKm(params.currentMileage)} / ${formatServerKm(params.targetMileage)}
          </td>
        </tr>`
      : '';

  return `<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <title>ADD Panel — Przypomnienie (Flota)</title>
</head>
<body style="margin:0;padding:24px;background-color:#F6F6F7;font-family:'DM Sans',Arial,sans-serif;color:#1D1E20;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="background:#333333;padding:20px 28px;border-bottom:3px solid #E22322;">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="color:#FFFFFF;font-size:20px;font-weight:700;letter-spacing:-0.02em;">
              <span style="color:#E22322;">add</span> Panel
            </td>
            <td style="color:#D1D5DB;font-size:12px;text-align:right;">
              Moduł Flota · Powiadomienie
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <p style="margin:0 0 8px 0;font-size:12px;font-weight:600;color:#E22322;letter-spacing:0.04em;text-transform:uppercase;">
          ${escapeHtml(params.urgencyLabel)}
        </p>
        <h1 style="margin:0 0 16px 0;font-size:20px;line-height:1.3;color:#1D1E20;">
          ${escapeHtml(params.reminderTypeLabel)} — ${escapeHtml(params.plateNumber)}
        </h1>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#374151;">
          ${escapeHtml(params.message)}
        </p>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #E5E7EB;margin-bottom:24px;">
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:#6B7280;font-size:13px;">Pojazd</td>
            <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:#1D1E20;font-size:13px;font-weight:600;text-align:right;">
              ${escapeHtml(params.vehicleLabel)} (${escapeHtml(params.plateNumber)})
            </td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:#6B7280;font-size:13px;">Kierowca</td>
            <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:#1D1E20;font-size:13px;font-weight:600;text-align:right;">
              ${escapeHtml(params.driverName || 'Nieprzypisany')}
            </td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:#6B7280;font-size:13px;">Termin realizacji</td>
            <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:#E22322;font-size:13px;font-weight:700;text-align:right;font-family:monospace;">
              ${escapeHtml(params.dueDate)}
            </td>
          </tr>
          ${mileageBlock}
        </table>
        <p style="margin:0;font-size:12px;color:#6B7280;line-height:1.5;">
          Wiadomość wygenerowana automatycznie przez system firmowy ADD Panel (moduł Flota). Po wykonaniu czynności zaktualizuj termin w panelu.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ============================================================================
// API Route Handlers
// ============================================================================

function createNotificationHandlers(deps: ServerAppDeps = {}) {
  const resolveAccessFn = deps.resolveAccess ?? fetchLiveServerMemberAccess;
  const projectId = deps.projectId ?? FIREBASE_PROJECT_ID;
  const databaseId = deps.databaseId ?? FIRESTORE_DATABASE_ID;
  const dnsLookupFn: PushDnsLookupFn =
    deps.dnsLookup ?? ((hostname) => dns.lookup(hostname, { all: true }));
  const sendWebPushFn: SendWebPushFn =
    deps.sendWebPush ?? ((sub, payload, options) => webpush.sendNotification(sub, payload, options));
  const checkEmailRevocationFn: CheckEmailRevocationFn =
    deps.checkEmailRevocationStatus ??
    (({ idToken, email }) =>
      checkMemberRevocationStatus({
        projectId,
        databaseId,
        idToken,
        email,
      }));

  const handleGetNotificationsConfig: express.RequestHandler = (req: AuthenticatedRequest, res) => {
    const canFleet = Boolean(req.authMember?.modules.fleet.view);
    const callerUid = req.authUser?.uid;
    const fleetSubCount = Array.from(pushSubscriptions.values()).filter((s) => {
      if (!s.canAccessFleet) return false;
      if (s.userId && revokedUserIds.has(s.userId)) return false;
      if (s.userEmail && revokedEmails.has(s.userEmail)) return false;
      return req.authMember?.canManageTeam || req.authMember?.canManageRoles || req.authMember?.isBootstrappedAdmin
        ? true
        : s.userId === callerUid;
    }).length;
    res.json({
      smtpConfigured: canFleet ? isSmtpConfigured() : false,
      smtpHost:
        canFleet && process.env.SMTP_HOST
          ? `${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587}`
          : null,
      smtpFrom: canFleet ? process.env.SMTP_FROM || 'ADD Panel <admin@add-firma.pl>' : null,
      vapidPublicKey: vapidKeys.publicKey,
      activePushSubscriptions: canFleet ? fleetSubCount : 0,
    });
  };

  const handlePostPushSubscribe: express.RequestHandler = async (req: AuthenticatedRequest, res) => {
    const { subscription } = req.body || {};
    if (!subscription || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
      res.status(400).json({ error: 'Nieprawidłowy obiekt subskrypcji Web Push.' });
      return;
    }

    const endpointCheck = await validateSafePushEndpoint(subscription.endpoint, dnsLookupFn);
    if (!endpointCheck.ok) {
      res.status(400).json({ error: endpointCheck.reason });
      return;
    }

    const p256dh = String(subscription.keys.p256dh || '').trim();
    const authKey = String(subscription.keys.auth || '').trim();
    if (p256dh.length < 16 || p256dh.length > 300 || authKey.length < 8 || authKey.length > 200) {
      res.status(400).json({ error: 'Nieprawidłowe klucze szyfrowania Web Push.' });
      return;
    }

    const cleanEndpoint = endpointCheck.url.toString();
    pushSubscriptions.set(cleanEndpoint, {
      endpoint: cleanEndpoint,
      keys: {
        p256dh,
        auth: authKey,
      },
      userId: req.authUser?.uid,
      userEmail: req.authUser?.email?.toLowerCase(),
      userRole: req.authMember?.roles[0],
      canAccessFleet: Boolean(req.authMember?.modules.fleet.view),
      subscribedAt: new Date().toISOString(),
    });
    res.json({ subscribed: true, totalSubscriptions: pushSubscriptions.size });
  };

  const handlePostPushSend: express.RequestHandler = async (req: AuthenticatedRequest, res) => {
    const { title, body, vehicleId, tag } = req.body || {};
    if (!title || !body) {
      res.status(400).json({ error: 'Wymagany tytuł i treść powiadomienia push.' });
      return;
    }

    const payload = JSON.stringify({
      title: String(title).slice(0, 120),
      body: String(body).slice(0, 300),
      vehicleId: vehicleId ? String(vehicleId) : null,
      tag: tag ? String(tag) : 'add-flota-reminder',
    });

    const callerUid = req.authUser?.uid;
    const callerCanInspectTeam = Boolean(
      req.authMember?.canManageTeam ||
        req.authMember?.canManageRoles ||
        req.authMember?.isBootstrappedAdmin
    );

    let deliveredCount = 0;
    let failedCount = 0;
    let fleetSubscriptionsCount = 0;

    for (const [endpoint, sub] of pushSubscriptions.entries()) {
      if (!sub.canAccessFleet) continue;

      const subEmail = sub.userEmail?.trim().toLowerCase();
      if ((sub.userId && revokedUserIds.has(sub.userId)) || (subEmail && revokedEmails.has(subEmail))) {
        pushSubscriptions.delete(endpoint);
        continue;
      }

      // Live re-verification of recipient status and fleet.view permission before every push send
      let recipientPermitted = false;
      if (sub.userId && callerUid && sub.userId === callerUid) {
        recipientPermitted = Boolean(req.authMember?.modules.fleet.view);
      } else if (callerCanInspectTeam && subEmail && req.authBearerToken) {
        try {
          const liveRecipient = await resolveAccessFn({
            projectId,
            databaseId,
            idToken: req.authBearerToken,
            uid: sub.userId || subEmail,
            email: subEmail,
            bootstrappedEmails: BOOTSTRAPPED_ADMIN_EMAILS,
          });
          if (!liveRecipient) {
            if (sub.userId) revokedUserIds.add(sub.userId);
            revokedEmails.add(subEmail);
            pushSubscriptions.delete(endpoint);
            continue;
          }
          recipientPermitted = Boolean(liveRecipient.permissions.modules.fleet.view);
        } catch {
          // Fail closed on verification failure
          continue;
        }
      } else {
        // Non-team-manager cannot verify another employee's live Firestore doc: fail closed
        continue;
      }

      if (!recipientPermitted) {
        pushSubscriptions.delete(endpoint);
        continue;
      }

      // Re-validate endpoint immediately prior to outbound send (prevents DNS rebinding TOCTOU)
      const recheck = await validateSafePushEndpoint(sub.endpoint, dnsLookupFn);
      if (!recheck.ok) {
        pushSubscriptions.delete(endpoint);
        continue;
      }

      fleetSubscriptionsCount += 1;
      const pinnedAgent = new https.Agent({
        lookup: (_hostname, options, callback) => {
          if (options.all) {
            callback(null, [{ address: recheck.verifiedIp, family: net.isIP(recheck.verifiedIp) === 6 ? 6 : 4 }]);
          } else {
            callback(null, recheck.verifiedIp, net.isIP(recheck.verifiedIp) === 6 ? 6 : 4);
          }
        },
        keepAlive: false,
        maxSockets: 1,
      });

      try {
        await sendWebPushFn(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          payload,
          { agent: pinnedAgent }
        );
        deliveredCount += 1;
      } catch (err: unknown) {
        failedCount += 1;
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          pushSubscriptions.delete(endpoint);
        }
      } finally {
        pinnedAgent.destroy();
      }
    }

    res.json({
      ok: true,
      deliveredCount,
      failedCount,
      registeredSubscriptions: fleetSubscriptionsCount,
    });
  };

  const handlePostSendReminderEmail: express.RequestHandler = async (
    req: AuthenticatedRequest,
    res
  ) => {
    const {
      to,
      cc,
      subject,
      message,
      plateNumber,
      vehicleLabel,
      driverName,
      reminderTypeLabel,
      dueDate,
      urgencyLabel,
      currentMileage,
      targetMileage,
    } = req.body || {};

    if (!to || typeof to !== 'string' || !to.includes('@')) {
      res.status(400).json({ error: 'Podaj poprawny adres e-mail odbiorcy.' });
      return;
    }
    if (!subject || !message) {
      res.status(400).json({ error: 'Wymagany temat i treść przypomnienia.' });
      return;
    }

    const cleanTo = String(to).trim().toLowerCase();
    const cleanCc = cc && typeof cc === 'string' && cc.includes('@') ? cc.trim().toLowerCase() : '';

    for (const targetEmail of [cleanTo, cleanCc].filter(Boolean)) {
      if (revokedEmails.has(targetEmail)) {
        res.status(403).json({
          error: 'Odbiorca powiadomienia ma zawieszone konto pracownika w ADD Panel.',
        });
        return;
      }
      if (
        req.authBearerToken &&
        (req.authMember?.canManageTeam ||
          req.authMember?.canManageRoles ||
          req.authMember?.isBootstrappedAdmin ||
          targetEmail === req.authUser?.email?.toLowerCase())
      ) {
        const revStatus = await checkEmailRevocationFn({
          idToken: req.authBearerToken,
          email: targetEmail,
        });
        if (revStatus === 'revoked') {
          revokedEmails.add(targetEmail);
          res.status(403).json({
            error: 'Odbiorca powiadomienia ma zawieszone konto pracownika w ADD Panel.',
          });
          return;
        }
      }
    }

    const html = buildCorporateEmailHtml({
      plateNumber: String(plateNumber || 'FLOTA'),
      vehicleLabel: String(vehicleLabel || 'Pojazd firmowy'),
      driverName: String(driverName || ''),
      reminderTypeLabel: String(reminderTypeLabel || 'Przypomnienie serwisowe'),
      dueDate: String(dueDate || ''),
      urgencyLabel: String(urgencyLabel || 'Przypomnienie ADD Panel'),
      message: String(message),
      currentMileage: typeof currentMileage === 'number' ? currentMileage : undefined,
      targetMileage: typeof targetMileage === 'number' ? targetMileage : undefined,
    });

    const fromAddress = process.env.SMTP_FROM || 'ADD Panel <admin@add-firma.pl>';
    const mailOptions = {
      from: fromAddress,
      to: String(to).trim(),
      cc: cc && typeof cc === 'string' && cc.includes('@') ? cc.trim() : undefined,
      subject: String(subject).slice(0, 200),
      text: `${subject}\n\n${message}\n\nPojazd: ${vehicleLabel} (${plateNumber})\nTermin: ${dueDate}\n\nADD Panel · Flota`,
      html,
    };

    try {
      if (isSmtpConfigured()) {
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT) || 587,
          secure: process.env.SMTP_SECURE === 'true',
          auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          },
        });
        const info = await transporter.sendMail(mailOptions);
        res.json({
          ok: true,
          deliveryStatus: 'sent',
          messageId: info.messageId,
          mode: 'smtp',
          htmlPreview: html,
        });
        return;
      }

      // No external SMTP credentials configured yet: compile real RFC-2822 message via Nodemailer jsonTransport
      const previewTransport = nodemailer.createTransport({ jsonTransport: true });
      const info = await previewTransport.sendMail(mailOptions);
      res.json({
        ok: true,
        deliveryStatus: 'preview_logged',
        messageId: info.messageId,
        mode: 'preview',
        htmlPreview: html,
        note: 'Brak skonfigurowanego serwera SMTP w zmiennych środowiskowych (SMTP_HOST/SMTP_USER/SMTP_PASS). Wygenerowano pełną wiadomość e-mail do podglądu i zapisano w dzienniku wysyłek.',
      });
    } catch (err: unknown) {
      console.error('Email dispatch error:', err);
      res.status(500).json({
        ok: false,
        deliveryStatus: 'failed',
        error: err instanceof Error ? err.message : 'Błąd wysyłki wiadomości e-mail.',
      });
    }
  };

  return {
    handleGetNotificationsConfig,
    handlePostPushSubscribe,
    handlePostPushSend,
    handlePostSendReminderEmail,
  };
}

// ============================================================================
// Support Email AI Auto-Extract (Gemini 4 Hydrogen, Server-Side Only)
// ============================================================================

const SUPPORT_EMAIL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    clientName: {
      type: Type.STRING,
      description:
        'Matched client name from the provided client list if identifiable, otherwise client company name or empty string.',
    },
    requestDate: {
      type: Type.STRING,
      description: 'Date when the email/request was sent in YYYY-MM-DD format, or empty string.',
    },
    date: {
      type: Type.STRING,
      description:
        'Date of the planned or completed support session/call in YYYY-MM-DD format, or empty string.',
    },
    startHour: {
      type: Type.INTEGER,
      description:
        'Start hour rounded to nearest full hour (integer 0-23, e.g. 9 for 09:00, 14 for 14:15). Return -1 if not found.',
    },
    endHour: {
      type: Type.INTEGER,
      description:
        'End hour rounded up to full hour (integer 1-24, must be > startHour if startHour >= 0). Return -1 if not found.',
    },
    status: {
      type: Type.STRING,
      description: 'Either "planned" (upcoming meeting/request to handle) or "completed" (already done).',
    },
    category: {
      type: Type.STRING,
      description: 'One of: "remote", "phone", "onsite", "incident", "config".',
    },
    billingMode: {
      type: Type.STRING,
      description: 'One of: "contract", "billable", "warranty", or empty string if unknown.',
    },
    meetingUrl: {
      type: Type.STRING,
      description:
        'Direct https:// call link (Microsoft Teams, Google Meet, Zoom, Webex) found in the email, or empty string.',
    },
    ticketRef: {
      type: Type.STRING,
      description: 'Ticket/INC/SR/Case reference number if present, otherwise empty string.',
    },
    description: {
      type: Type.STRING,
      description:
        'Concise, clear Polish summary (1-2 sentences, max 300 chars) of the support request or action.',
    },
    detectedSignals: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Short Polish labels listing what key details were detected (e.g. "Klient", "Link do calla", "Godziny").',
    },
  },
  required: [
    'clientName',
    'requestDate',
    'date',
    'startHour',
    'endHour',
    'status',
    'category',
    'billingMode',
    'meetingUrl',
    'ticketRef',
    'description',
    'detectedSignals',
  ],
};

const ISO_DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const HTTP_URL_RE = /^https?:\/\/[^\s]+$/i;
const VALID_CATEGORIES = new Set(['remote', 'phone', 'onsite', 'incident', 'config']);
const VALID_BILLING = new Set(['contract', 'billable', 'warranty']);

const handlePostSupportParseEmail: express.RequestHandler = async (req, res) => {
  const { emailText, clients, todayIso } = req.body || {};

  if (!emailText || typeof emailText !== 'string' || emailText.trim().length < 5) {
    res.status(400).json({ error: 'Wklej treść wiadomości e-mail (minimum kilka słów).' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error:
        'Brak skonfigurowanego klucza GEMINI_API_KEY po stronie serwera. Skonfiguruj sekret GEMINI_API_KEY, aby korzystać z automatycznej analizy maili.',
    });
    return;
  }

  const safeClients: string[] = Array.isArray(clients)
    ? clients
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .map((c) => c.trim().slice(0, 120))
        .slice(0, 50)
    : [];

  const today =
    typeof todayIso === 'string' && ISO_DATE_RE.test(todayIso.trim())
      ? todayIso.trim()
      : new Date().toISOString().slice(0, 10);

  const clippedEmail = maskSupportEmailPii(emailText.trim().slice(0, 12000));

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const prompt = [
      `Jesteś asystentem administracyjnym w firmie ADD. Przeanalizuj poniższą treść maila ze zgłoszeniem supportowym lub zaproszeniem na spotkanie/call i wyciągnij kluczowe pola do rejestru godzin supportu.`,
      `Dzisiejsza data: ${today}.`,
      `Lista znanych klientów w systemie (dopasuj dokładną nazwę z listy, jeśli mail dotyczy tego klienta lub jego domeny, np. @rockwellautomation.com -> Rockwell, @colpal.com / @colgate.com -> Colgate): ${safeClients.length > 0 ? safeClients.join(', ') : '(brak listy)'}.`,
      `Zasady:`,
      `- Godziny zawsze zaokrąglaj do pełnych godzin (np. 10:15-11:30 -> startHour: 10, endHour: 12; spotkanie o 14:00 bez czasu trwania -> startHour: 14, endHour: 15). Jeśli brak godzin, zwróć -1.`,
      `- Jeśli w mailu jest data wysłania wiadomości (np. "Sent:", "Wysłano:", "Date:"), wpisz ją jako requestDate (YYYY-MM-DD). Jeśli podano termin spotkania/wsparcia (np. "jutro o 10", "w piątek 14:00"), wylicz dokładną datę YYYY-MM-DD względem dzisiejszej daty ${today} i wpisz w pole date.`,
      `- Jeśli termin spotkania jest w przyszłości albo mail to nowe zgłoszenie do realizacji, ustaw status="planned". Jeśli mail opisuje już wykonane wsparcie, ustaw status="completed".`,
      `- Wyciągnij bezpośredni link do calla (Teams, Google Meet, Zoom, Webex) jeśli występuje w treści.`,
      `- Wyciągnij numer zgłoszenia / ticketa (np. INC..., SR..., CASE..., #12345) jeśli występuje.`,
      `- W polu description napisz zwięzłe, konkretne podsumowanie po polsku (1-2 zdania), gotowe do wpisu w rejestrze godzin.`,
      ``,
      `TREŚĆ MAILA:`,
      clippedEmail,
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: SUPPORT_EMAIL_SCHEMA,
      },
    });

    const rawText = response.text?.trim() || '{}';
    const parsed = JSON.parse(rawText) as Record<string, unknown>;

    const rawStart = Number(parsed.startHour);
    const rawEnd = Number(parsed.endHour);
    const startHour =
      Number.isInteger(rawStart) && rawStart >= 0 && rawStart <= 23 ? rawStart : -1;
    let endHour = Number.isInteger(rawEnd) && rawEnd >= 1 && rawEnd <= 24 ? rawEnd : -1;
    if (startHour >= 0 && (endHour <= startHour || endHour < 1)) {
      endHour = Math.min(24, startHour + 1);
    }

    const rawUrl = typeof parsed.meetingUrl === 'string' ? parsed.meetingUrl.trim() : '';
    const meetingUrl = HTTP_URL_RE.test(rawUrl) ? rawUrl.slice(0, 500) : '';

    const rawRequestDate = typeof parsed.requestDate === 'string' ? parsed.requestDate.trim() : '';
    const requestDate = ISO_DATE_RE.test(rawRequestDate) ? rawRequestDate : '';

    const rawDate = typeof parsed.date === 'string' ? parsed.date.trim() : '';
    const date = ISO_DATE_RE.test(rawDate) ? rawDate : '';

    const status = parsed.status === 'completed' ? 'completed' : 'planned';
    const category =
      typeof parsed.category === 'string' && VALID_CATEGORIES.has(parsed.category)
        ? parsed.category
        : 'remote';
    const billingMode =
      typeof parsed.billingMode === 'string' && VALID_BILLING.has(parsed.billingMode)
        ? parsed.billingMode
        : '';

    const clientName =
      typeof parsed.clientName === 'string' ? parsed.clientName.trim().slice(0, 120) : '';
    const ticketRef =
      typeof parsed.ticketRef === 'string' ? parsed.ticketRef.trim().slice(0, 60) : '';
    const description =
      typeof parsed.description === 'string' ? parsed.description.trim().slice(0, 600) : '';
    const detectedSignals = Array.isArray(parsed.detectedSignals)
      ? parsed.detectedSignals
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 8)
      : [];

    res.json({
      ok: true,
      result: {
        clientName,
        requestDate,
        date,
        startHour,
        endHour,
        status,
        category,
        billingMode,
        meetingUrl,
        ticketRef,
        description,
        detectedSignals,
      },
    });
  } catch (err: unknown) {
    console.error('Support email parse error:', err);
    res.status(500).json({
      error: 'Nie udało się przeanalizować treści wiadomości e-mail. Spróbuj ponownie za chwilę.',
    });
  }
};

// ============================================================================
// Sales Offer Single-Field AI Parser (Gemini 4 Hydrogen, Server-Side Only)
// ============================================================================

const SALES_OFFER_PARSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    clientName: {
      type: Type.STRING,
      description: 'B2B company or institution name (Oferta dla). Empty string if not provided.',
    },
    clientDetails: {
      type: Type.STRING,
      description:
        'Company address and/or NIP ONLY (no personal names or private phones). Empty string if not provided.',
    },
    clientEmail: {
      type: Type.STRING,
      description: 'Functional/company email address if explicitly given, otherwise empty string.',
    },
    siteName: {
      type: Type.STRING,
      description: 'Installation site name and/or address (Obiekt). Empty string if not provided.',
    },
    documentDate: {
      type: Type.STRING,
      description: 'Offer date in YYYY-MM-DD format if specified, otherwise empty string.',
    },
    validDays: {
      type: Type.INTEGER,
      description: 'Offer validity in days (1-365). Return 0 if not mentioned.',
    },
    revisionDescription: {
      type: Type.STRING,
      description: 'Revision note if mentioned (e.g. "Wersja bazowa" or update note), otherwise empty string.',
    },
    installationType: {
      type: Type.STRING,
      description: 'Installation type (e.g. "Telewizja dozorowa CCTV IP", "Kontrola dostępu (KD)"). Empty string if not mentioned.',
    },
    systemName: {
      type: Type.STRING,
      description: 'System name (e.g. "Hikvision", "Satel", "Roger"). Empty string if not mentioned.',
    },
    manufacturerCountry: {
      type: Type.STRING,
      description: 'Manufacturer / country if mentioned, otherwise empty string.',
    },
    preparedBy: {
      type: Type.STRING,
      description: 'Sales rep name (Opracował) if explicitly mentioned, otherwise empty string.',
    },
    installationMaterialsNet: {
      type: Type.NUMBER,
      description: 'Section C: Materiały instalacyjne netto PLN. 0 if not mentioned.',
    },
    cablingWorkNet: {
      type: Type.NUMBER,
      description: 'Section D1: Ułożenie okablowania netto PLN. 0 if not mentioned.',
    },
    mountingWorkNet: {
      type: Type.NUMBER,
      description: 'Section D2: Montaż urządzeń i podłączenia netto PLN. 0 if not mentioned.',
    },
    commissioningWorkNet: {
      type: Type.NUMBER,
      description: 'Section D3: Uruchomienie, konfigurowanie, programowanie i testowanie netto PLN. 0 if not mentioned.',
    },
    trainingNet: {
      type: Type.NUMBER,
      description: 'Section E: Szkolenie netto PLN. 0 if not mentioned.',
    },
    designDocsNet: {
      type: Type.NUMBER,
      description: 'Section F: Dokumentacja projektowa i submitale netto PLN. 0 if not mentioned.',
    },
    asBuiltDocsNet: {
      type: Type.NUMBER,
      description: 'Section G: Dokumentacja powykonawcza i instrukcje użytkowania netto PLN. 0 if not mentioned.',
    },
    commercialTerms: {
      type: Type.STRING,
      description: 'Custom commercial terms if explicitly provided in the brief, otherwise empty string.',
    },
    equipmentItems: {
      type: Type.ARRAY,
      description: 'ONLY the products explicitly listed/selected by the sales rep.',
      items: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            description: 'ADD equipment category header (e.g., "Rejestratory NVR HIK", "Dyski HDD", "IP Cameras / Bullet - HIK", "IP Cameras / Dome - HIK", "Przełączniki Sieciowe PoE / Switch PoE", "Akcesoria montażowe").',
          },
          symbol: {
            type: Type.STRING,
            description: 'Product model/symbol (matched from ADD catalog if applicable).',
          },
          description: {
            type: Type.STRING,
            description: 'Clean technical product description (copied verbatim from ADD catalog if matched).',
          },
          quantity: {
            type: Type.INTEGER,
            description: 'Quantity in pieces (>= 1).',
          },
          unitPriceNet: {
            type: Type.NUMBER,
            description: 'Net unit price in PLN. Use sales rep price if stated, otherwise matched catalog price, or 0 if unknown.',
          },
          purchasePriceNet: {
            type: Type.NUMBER,
            description: 'Optional internal purchase price per unit if stated by sales rep, otherwise 0.',
          },
        },
        required: ['category', 'symbol', 'description', 'quantity', 'unitPriceNet'],
      },
    },
    detectedSummary: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Short Polish summary chips of what was extracted (max 6 items).',
    },
    missingHints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Short Polish warnings if any critical field (like unit price or client name) was missing (max 5 items).',
    },
  },
  required: [
    'clientName',
    'clientDetails',
    'clientEmail',
    'siteName',
    'documentDate',
    'validDays',
    'revisionDescription',
    'installationType',
    'systemName',
    'manufacturerCountry',
    'preparedBy',
    'installationMaterialsNet',
    'cablingWorkNet',
    'mountingWorkNet',
    'commissioningWorkNet',
    'trainingNet',
    'designDocsNet',
    'asBuiltDocsNet',
    'commercialTerms',
    'equipmentItems',
    'detectedSummary',
    'missingHints',
  ],
};

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clampMoneyServer(val: unknown, max = 10000000): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(Math.min(max, n) * 100) / 100;
}

const handlePostSalesParseOffer: express.RequestHandler = async (req: AuthenticatedRequest, res) => {
  const { briefText, catalog, companies, todayIso } = req.body || {};
  const memberPerms = req.authMember!;

  if (!briefText || typeof briefText !== 'string' || briefText.trim().length < 8) {
    res.status(400).json({
      error: 'Wpisz lub wklej dane oferty w polu tekstowym (np. firmę, obiekt, wybrane produkty i ceny).',
    });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error:
        'Brak skonfigurowanego klucza GEMINI_API_KEY po stronie serwera. Sprawdź konfigurację w Settings > Secrets.',
    });
    return;
  }

  const today =
    typeof todayIso === 'string' && ISO_DATE_RE.test(todayIso.trim())
      ? todayIso.trim()
      : new Date().toISOString().slice(0, 10);

  const safeCatalog = Array.isArray(catalog)
    ? catalog
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 120)
        .map((item) => ({
          category: String(item.category || '').trim().slice(0, 120),
          symbol: String(item.symbol || '').trim().slice(0, 80),
          description: String(item.description || '').trim().slice(0, 500),
          unitPriceNet: memberPerms.canViewOffersPricing
            ? clampMoneyServer(item.unitPriceNet, 1000000)
            : 0,
          manufacturer: String(item.manufacturer || '').trim().slice(0, 80),
        }))
        .filter((item) => item.symbol || item.description)
    : [];

  const safeCompanies = Array.isArray(companies)
    ? companies
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .slice(0, 80)
        .map((c) => ({
          companyName: String(c.companyName || '').trim().slice(0, 160),
          nip: String(c.nip || '').trim().slice(0, 24),
          companyAddress: String(c.companyAddress || '').trim().slice(0, 240),
          functionalEmail: String(c.functionalEmail || '').trim().slice(0, 160),
          sites: Array.isArray(c.sites)
            ? c.sites
                .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
                .slice(0, 20)
                .map((s) => ({
                  name: String(s.name || '').trim().slice(0, 120),
                  address: String(s.address || '').trim().slice(0, 180),
                  systemScope: String(s.systemScope || '').trim().slice(0, 120),
                }))
            : [],
        }))
        .filter((c) => c.companyName)
    : [];

  const clippedBrief = briefText.trim().slice(0, 15000);

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const catalogContext =
      safeCatalog.length > 0
        ? safeCatalog
            .map(
              (c, idx) =>
                `${idx + 1}. [${c.category}] Symbol: ${c.symbol} | Cena katalogowa netto: ${c.unitPriceNet} zł | Opis: ${c.description.replace(/\s+/g, ' ')}`
            )
            .join('\n')
        : '(katalog pusty)';

    const companiesContext =
      safeCompanies.length > 0
        ? safeCompanies
            .map((c, idx) => {
              const siteText =
                c.sites.length > 0
                  ? ` | Obiekty: ${c.sites.map((s) => `${s.name} (${s.address}, ${s.systemScope})`).join('; ')}`
                  : '';
              return `${idx + 1}. ${c.companyName}${c.nip ? ` (NIP: ${c.nip})` : ''}${c.companyAddress ? `, ${c.companyAddress}` : ''}${c.functionalEmail ? `, email: ${c.functionalEmail}` : ''}${siteText}`;
            })
            .join('\n')
        : '(brak zapisanych firm w kartotece)';

    const prompt = [
      `Jesteś asystentem ofertowania w firmie ADD (systemy zabezpieczeń CCTV, KD, SSWiN, sieci PoE).`,
      `Twoim zadaniem jest wyłącznie ustrukturyzowanie danych wpisanych przez handlowca w jedno pole tekstowe, aby automatycznie wypełnić formularz oferty ADD i wygenerować 2-stronicowy dokument PDF.`,
      `Dzisiejsza data: ${today}.`,
      ``,
      `KRYTYCZNE ZASADY:`,
      `1. HANDLOWIEC SAM DOBIERA PRODUKTY: Wyciągnij WYŁĄCZNIE produkty wymienione przez handlowca. NIE dodawaj, NIE sugeruj i NIE dopisuj żadnych dodatkowych urządzeń ani akcesoriów, których handlowiec nie podał.`,
      `2. DOPASOWANIE DO KATALOGU ADD: Jeśli produkt podany przez handlowca odpowiada pozycji z poniższego katalogu ADD (po symbolu, fragmencie modelu lub nazwie), użyj dokładnego symbolu, kategorii oraz pełnego opisu technicznego z katalogu. Jeśli handlowiec podał własną cenę jednostkową netto — ZAWSZE zachowaj cenę handlowca. Jeśli handlowiec nie podał ceny dla dopasowanej pozycji z katalogu, użyj ceny katalogowej netto. Jeśli produktu nie ma w katalogu i brak ceny, wpisz unitPriceNet: 0 i dodaj krótką uwagę w missingHints.`,
      `3. RODO (TYLKO DANE B2B): W polu clientDetails wpisuj wyłącznie nazwę/adres siedziby firmy oraz NIP — NIE przenoś prywatnych danych osobowych. Jeśli w tekście pojawia się firma/obiekt z kartoteki B2B ADD, uzupełnij jej oficjalną nazwę, NIP/adres oraz obiekt.`,
      `4. SEKCJE KOSZTÓW C–G (netto PLN):`,
      `   - C: installationMaterialsNet (materiały instalacyjne, kable, peszle, korytka itp. jeśli podano łącznie jako materiały)`,
      `   - D1: cablingWorkNet (ułożenie okablowania / okablowanie)`,
      `   - D2: mountingWorkNet (montaż urządzeń i podłączenia / montaż)`,
      `   - D3: commissioningWorkNet (uruchomienie, konfigurowanie, programowanie, testowanie)`,
      `   - Jeśli handlowiec podał jedną zbiorczą kwotę za "roboty" / "montaż i uruchomienie", przypisz ją do mountingWorkNet i napisz o tym w detectedSummary.`,
      `   - E: trainingNet (szkolenie), F: designDocsNet (dokumentacja projektowa / submitale), G: asBuiltDocsNet (dokumentacja powykonawcza).`,
      `5. Jeśli w tekście podano cenę ŁĄCZNĄ za kilka sztuk (np. "10 kamer za 4000 zł łącznie"), przelicz na cenę jednostkową unitPriceNet (400 zł). Jeśli podano "po 400 zł" / "400 zł/szt", wpisz unitPriceNet: 400.`,
      ``,
      `KATALOG URZĄDZEŃ ADD:`,
      catalogContext,
      ``,
      `KARTOTEKA B2B "FIRMY I OBIEKTY" (bez danych osobowych):`,
      companiesContext,
      ``,
      `DANE WPISANE PRZEZ HANDLOWCA (JEDNO POLE):`,
      clippedBrief,
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: SALES_OFFER_PARSE_SCHEMA,
      },
    });

    const rawText = response.text?.trim() || '{}';
    const parsed = JSON.parse(rawText) as Record<string, unknown>;

    const rawEmail = typeof parsed.clientEmail === 'string' ? parsed.clientEmail.trim().slice(0, 160) : '';
    const clientEmail = SIMPLE_EMAIL_RE.test(rawEmail) ? rawEmail : '';

    const rawDocDate = typeof parsed.documentDate === 'string' ? parsed.documentDate.trim() : '';
    const documentDate = ISO_DATE_RE.test(rawDocDate) ? rawDocDate : '';

    const rawValidDays = Number(parsed.validDays);
    const validDays =
      Number.isInteger(rawValidDays) && rawValidDays >= 1 && rawValidDays <= 365 ? rawValidDays : 0;

    const rawItems = Array.isArray(parsed.equipmentItems) ? parsed.equipmentItems : [];
    const equipmentItems = rawItems
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 150)
      .map((item) => {
        const qtyNum = Math.round(Number(item.quantity));
        const quantity = Number.isFinite(qtyNum) && qtyNum >= 1 ? Math.min(100000, qtyNum) : 1;
        const purchase = clampMoneyServer(item.purchasePriceNet, 10000000);
        return {
          category: String(item.category || 'Urządzenia').trim().slice(0, 120) || 'Urządzenia',
          symbol: String(item.symbol || '').trim().slice(0, 80),
          description: String(item.description || '').trim().slice(0, 1000) || 'Urządzenie',
          quantity,
          unitPriceNet: clampMoneyServer(item.unitPriceNet, 10000000),
          ...(purchase > 0 ? { purchasePriceNet: purchase } : {}),
        };
      });

    const detectedSummary = Array.isArray(parsed.detectedSummary)
      ? parsed.detectedSummary
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 120))
          .slice(0, 8)
      : [];

    const missingHints = Array.isArray(parsed.missingHints)
      ? parsed.missingHints
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 180))
          .slice(0, 6)
      : [];

    const rawParsedOffer = {
      clientName: typeof parsed.clientName === 'string' ? parsed.clientName.trim().slice(0, 160) : '',
      clientDetails: typeof parsed.clientDetails === 'string' ? parsed.clientDetails.trim().slice(0, 400) : '',
      clientEmail,
      siteName: typeof parsed.siteName === 'string' ? parsed.siteName.trim().slice(0, 240) : '',
      documentDate,
      validDays,
      revisionDescription:
        typeof parsed.revisionDescription === 'string'
          ? parsed.revisionDescription.trim().slice(0, 300)
          : '',
      installationType:
        typeof parsed.installationType === 'string' ? parsed.installationType.trim().slice(0, 160) : '',
      systemName: typeof parsed.systemName === 'string' ? parsed.systemName.trim().slice(0, 120) : '',
      manufacturerCountry:
        typeof parsed.manufacturerCountry === 'string'
          ? parsed.manufacturerCountry.trim().slice(0, 120)
          : '',
      preparedBy: typeof parsed.preparedBy === 'string' ? parsed.preparedBy.trim().slice(0, 120) : '',
      installationMaterialsNet: clampMoneyServer(parsed.installationMaterialsNet),
      cablingWorkNet: clampMoneyServer(parsed.cablingWorkNet),
      mountingWorkNet: clampMoneyServer(parsed.mountingWorkNet),
      commissioningWorkNet: clampMoneyServer(parsed.commissioningWorkNet),
      trainingNet: clampMoneyServer(parsed.trainingNet),
      designDocsNet: clampMoneyServer(parsed.designDocsNet),
      asBuiltDocsNet: clampMoneyServer(parsed.asBuiltDocsNet),
      commercialTerms:
        typeof parsed.commercialTerms === 'string' ? parsed.commercialTerms.trim().slice(0, 1500) : '',
      equipmentItems,
      detectedSummary,
      missingHints,
    };

    res.json({
      ok: true,
      result: sanitizeParsedOfferByPermissions(rawParsedOffer, memberPerms),
    });
  } catch (err: unknown) {
    console.error('Sales offer parse error:', err);
    res.status(500).json({
      error:
        'Nie udało się przetworzyć danych oferty. Sprawdź treść w polu i spróbuj ponownie za chwilę.',
    });
  }
};

const CATALOG_DEVICE_PARSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      description: 'List of 1 or more devices extracted exclusively from the user loose text.',
      items: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            description:
              'Best matching ADD device category (e.g. "Rejestratory NVR HIK", "Dyski HDD", "IP Cameras / Bullet - HIK", "IP Cameras / Dome - HIK", "Przełączniki Sieciowe PoE / Switch PoE", "Akcesoria montażowe", "Kontrola dostępu / SSWiN", "Urządzenia sieciowe / UPS").',
          },
          symbol: {
            type: Type.STRING,
            description:
              'Normalized product symbol / model code (e.g. "DS-2CD2047G2H-LIU"). If no model code was given, provide a concise short code or model name.',
          },
          manufacturer: {
            type: Type.STRING,
            description:
              'Manufacturer name (e.g. "Hikvision", "Seagate", "Dahua", "Satel", "Roger", "TP-Link", "Pulsar"). Infer from symbol prefix if clear (e.g. DS- -> Hikvision), else empty string.',
          },
          unitPriceNet: {
            type: Type.NUMBER,
            description:
              'Unit net price in PLN. Convert gross (brutto) to net (/ 1.23) if brutto is stated; divide total by quantity if total price is given; 0 if no price was provided.',
          },
          quantity: {
            type: Type.INTEGER,
            description: 'Quantity mentioned in text (integer >= 1). Default 1 if not mentioned.',
          },
          description: {
            type: Type.STRING,
            description:
              'Clean, professional technical specification suitable for an ADD customer PDF offer (concise multi-line technical parameters, no prices, quantities, or conversational text).',
          },
        },
        required: ['category', 'symbol', 'manufacturer', 'unitPriceNet', 'quantity', 'description'],
      },
    },
  },
  required: ['items'],
};

const DEFAULT_ADD_CATALOG_CATEGORIES = [
  'Rejestratory NVR HIK',
  'Dyski HDD',
  'IP Cameras / Bullet - HIK',
  'IP Cameras / Dome - HIK',
  'Przełączniki Sieciowe PoE / Switch PoE',
  'Akcesoria montażowe',
  'Kontrola dostępu / SSWiN',
  'Urządzenia sieciowe / UPS',
];

const handlePostSalesParseCatalogItem: express.RequestHandler = async (
  req: AuthenticatedRequest,
  res
) => {
  const { rawText, categories } = req.body || {};
  const canPrice = Boolean(req.authMember?.canViewOffersPricing);

  if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 3) {
    res.status(400).json({
      error: 'Wpisz lub wklej luźną informację o urządzeniu (np. symbol, nazwę, parametry lub cenę).',
    });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error:
        'Brak skonfigurowanego klucza GEMINI_API_KEY po stronie serwera. Sprawdź konfigurację w Settings > Secrets.',
    });
    return;
  }

  const clippedText = rawText.trim().slice(0, 8000);
  const safeCategories = Array.isArray(categories)
    ? categories
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .map((c) => c.trim().slice(0, 120))
        .slice(0, 40)
    : [];

  const categoryPool =
    safeCategories.length > 0 ? safeCategories : DEFAULT_ADD_CATALOG_CATEGORIES;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const prompt = [
      `Jesteś asystentem katalogu urządzeń firmy ADD (systemy zabezpieczeń: CCTV IP, NVR, dyski HDD, switche PoE, KD, SSWiN, akcesoria montażowe).`,
      `Przekształć poniższą luźną informację (notatkę handlowca, wklejkę z maila hurtowni lub fragment karty katalogowej) w ustrukturyzowaną pozycję katalogową.`,
      ``,
      `ZASADY:`,
      `1. Wyciągnij WYŁĄCZNIE urządzenia faktycznie obecne w tekście użytkownika. NIE dopisuj żadnych dodatkowych produktów ani akcesoriów.`,
      `2. Jeśli użytkownik opisał jedno urządzenie, zwróć tablicę z 1 elementem. Jeśli wkleił listę kilku urządzeń, zwróć każde jako osobny element.`,
      `3. Kategoria (category): dopasuj najlepiej pasującą nazwę z listy kategorii ADD poniżej; jeśli żadna nie pasuje, podaj krótką rzeczową kategorię w tym samym stylu.`,
      `4. Symbol (symbol): wyciągnij dokładny kod/symbol modelu (np. DS-2CD2047G2H-LIU, ST6000VX001) bez zbędnych spacji lub cudzysłowów. Jeśli brak symbolu, wpisz krótką nazwę modelu.`,
      `5. Producent (manufacturer): podaj producenta (np. Hikvision, Seagate, Dahua, Pulsar, Satel, Roger, TP-Link). Jeśli symbol jednoznacznie wskazuje na Hikvision (np. DS-...), wpisz Hikvision.`,
      `6. Cena jednostkowa netto (unitPriceNet): wyciągnij cenę w PLN netto za 1 sztukę. Jeśli podano cenę brutto, przelicz na netto (/ 1.23). Jeśli podano łączną kwotę za kilka sztuk (np. "4 szt za 1600 zł"), przelicz na cenę za 1 szt. Jeśli nie podano ceny, wpisz 0.`,
      `7. Ilość (quantity): liczba całkowita >= 1 (domyślnie 1, jeśli nie podano ilości).`,
      `8. Opis techniczny (description): sformułuj czysty, profesjonalny opis techniczny gotowy do wydruku w ofercie PDF dla klienta (krótkie linie z kluczowymi parametrami; bez cen, ilości, słów "netto/brutto" i uwag potocznych).`,
      ``,
      `DOSTĘPNE KATEGORIE ADD:`,
      categoryPool.map((c) => `- ${c}`).join('\n'),
      ``,
      `LUŹNA INFORMACJA O URZĄDZENIU:`,
      clippedText,
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: CATALOG_DEVICE_PARSE_SCHEMA,
      },
    });

    const responseText = response.text?.trim() || '{}';
    const parsed = JSON.parse(responseText) as { items?: unknown[] };
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

    const items = rawItems
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 25)
      .map((item) => {
        const qtyNum = Math.round(Number(item.quantity));
        const quantity = Number.isFinite(qtyNum) && qtyNum >= 1 ? Math.min(10000, qtyNum) : 1;
        return {
          category:
            String(item.category || categoryPool[0] || 'Urządzenia').trim().slice(0, 120) ||
            'Urządzenia',
          symbol: String(item.symbol || '').trim().slice(0, 80),
          manufacturer: String(item.manufacturer || '').trim().slice(0, 80),
          unitPriceNet: canPrice ? clampMoneyServer(item.unitPriceNet, 10000000) : 0,
          quantity,
          description: String(item.description || '').trim().slice(0, 1000),
        };
      })
      .filter((item) => item.symbol || item.description);

    if (items.length === 0) {
      res.status(422).json({
        error: 'Nie udało się rozpoznać urządzenia z podanego tekstu. Dopisz nazwę lub symbol modelu.',
      });
      return;
    }

    res.json({ ok: true, items });
  } catch (err: unknown) {
    console.error('Catalog device parse error:', err);
    res.status(500).json({
      error: 'Nie udało się przetworzyć opisu urządzenia. Spróbuj ponownie za chwilę.',
    });
  }
};

// ============================================================================
// Server-Side Background Email Digest Scheduler (Flota, Faktury, Przeglądy, Hikvision, Support)
// ============================================================================

type DigestModuleKey =
  | 'fleet'
  | 'hikvision'
  | 'invoices'
  | 'inspections'
  | 'support'
  | 'contracts';

interface ServerDigestItem {
  moduleKey: DigestModuleKey;
  moduleLabel: string;
  title: string;
  subtitle: string;
  dueDate: string;
  urgencyLabel: string;
  severity: 'overdue' | 'warning' | 'today';
  dedupeKey?: string;
}

interface BackgroundRunRecord {
  runAt: string;
  recipient: string;
  itemCount: number;
  status: 'sent' | 'preview_logged' | 'failed' | 'skipped';
  trigger: 'scheduled' | 'manual';
  note?: string;
}

interface BackgroundReminderState {
  enabled: boolean;
  recipientEmail: string;
  ccEmail: string;
  intervalHours: number;
  sendHourLocal: number;
  items: ServerDigestItem[];
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastDeliveryStatus: 'sent' | 'preview_logged' | 'failed' | 'skipped' | null;
  lastError: string | null;
  lastHtmlPreview: string | null;
  recentRuns: BackgroundRunRecord[];
  inFlight: boolean;
}

const bgReminderState: BackgroundReminderState = {
  enabled: false,
  recipientEmail: '',
  ccEmail: '',
  intervalHours: 24,
  sendHourLocal: 8,
  items: [],
  lastRunAt: null,
  nextRunAt: null,
  lastDeliveryStatus: null,
  lastError: null,
  lastHtmlPreview: null,
  recentRuns: [],
  inFlight: false,
};

const sentMilestoneDedupeKeys = new Set<string>();
const MAX_MILESTONE_DEDUPE_KEYS = 5000;
let activeMilestoneDedupeStorePath: string | null = null;

function resolveMilestoneDedupeStorePath(deps: ServerAppDeps = {}): string | null {
  if (deps.milestoneDedupeStorePath !== undefined) {
    return deps.milestoneDedupeStorePath;
  }
  const envPath = process.env.MILESTONE_DEDUPE_PATH?.trim();
  if (envPath) {
    return path.resolve(envPath);
  }
  if (process.env.VITEST) {
    return null;
  }
  return path.resolve(__dirname, '.data', 'milestone-dedupe.json');
}

function loadMilestoneDedupeKeys(storePath: string | null): void {
  if (!storePath) return;
  try {
    if (!fs.existsSync(storePath)) return;
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw) as { keys?: unknown };
    if (!Array.isArray(parsed?.keys)) return;
    for (const item of parsed.keys) {
      if (typeof item === 'string' && item.trim()) {
        sentMilestoneDedupeKeys.add(item.trim().slice(0, 120));
        if (sentMilestoneDedupeKeys.size > MAX_MILESTONE_DEDUPE_KEYS) {
          const oldest = sentMilestoneDedupeKeys.values().next().value;
          if (oldest) sentMilestoneDedupeKeys.delete(oldest);
        }
      }
    }
  } catch (err) {
    console.warn('Could not load milestone dedupe store:', err);
  }
}

function persistMilestoneDedupeKeys(storePath: string | null): void {
  if (!storePath) return;
  try {
    const dir = path.dirname(storePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
    const payload = JSON.stringify(
      {
        version: 1,
        updatedAt: new Date().toISOString(),
        keys: Array.from(sentMilestoneDedupeKeys).slice(-MAX_MILESTONE_DEDUPE_KEYS),
      },
      null,
      2
    );
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, storePath);
  } catch (err) {
    console.warn('Could not persist milestone dedupe store:', err);
  }
}

function resolveDigestModuleKey(rawKey: unknown, rawLabel: unknown): DigestModuleKey | null {
  if (
    rawKey === 'fleet' ||
    rawKey === 'hikvision' ||
    rawKey === 'invoices' ||
    rawKey === 'inspections' ||
    rawKey === 'support' ||
    rawKey === 'contracts'
  ) {
    return rawKey;
  }
  const label = String(rawLabel || '').trim().toLowerCase();
  if (label === 'flota' || label.startsWith('flota ')) return 'fleet';
  if (label === 'hikvision' || label.includes('hikvision')) return 'hikvision';
  if (label === 'faktury' || label.includes('faktur')) return 'invoices';
  if (label === 'przeglądy' || label.includes('przegl')) return 'inspections';
  if (label.includes('umow') || label.includes('gwaranc')) return 'contracts';
  if (label === 'wsparcie' || label.includes('wsparc') || label.includes('support')) return 'support';
  return null;
}

function scrubCurrencyIfUnauthorized(text: string, canViewContractsFinance: boolean): string {
  if (canViewContractsFinance || !text) return text;
  return text.replace(
    /\d+(?:[\s\u00a0.]\d{3})*(?:,\d{1,2})?\s*(?:zł|PLN|EUR)\b/gi,
    '[kwota ukryta]'
  );
}

function filterDigestItemsForMember(
  items: readonly ServerDigestItem[],
  memberPerms: EffectivePermissions
): ServerDigestItem[] {
  return items
    .filter((item) => Boolean(memberPerms.modules[item.moduleKey]?.view))
    .map((item) => ({
      ...item,
      title: scrubCurrencyIfUnauthorized(item.title, memberPerms.canViewContractsFinance),
      subtitle: scrubCurrencyIfUnauthorized(item.subtitle, memberPerms.canViewContractsFinance),
    }));
}

function computeNextBackgroundRunIso(
  enabled: boolean,
  recipientEmail: string,
  intervalHours: number,
  sendHourLocal: number,
  lastRunAt: string | null
): string | null {
  if (!enabled || !recipientEmail) return null;
  const now = new Date();
  if (intervalHours >= 24) {
    const candidate = new Date(now);
    candidate.setHours(sendHourLocal, 0, 0, 0);
    if (candidate.getTime() <= now.getTime()) {
      candidate.setDate(candidate.getDate() + Math.max(1, Math.round(intervalHours / 24)));
    }
    return candidate.toISOString();
  }
  const baseMs = lastRunAt ? new Date(lastRunAt).getTime() : now.getTime();
  const safeBase = Number.isFinite(baseMs) ? baseMs : now.getTime();
  const nextMs = Math.max(now.getTime() + 60_000, safeBase + intervalHours * 3600_000);
  return new Date(nextMs).toISOString();
}

function buildBackgroundDigestEmailHtml(params: {
  items: ServerDigestItem[];
  generatedAtIso: string;
  appUrl: string;
}): string {
  const overdueItems = params.items.filter((i) => i.severity === 'overdue' || i.severity === 'today');
  const warningItems = params.items.filter((i) => i.severity === 'warning');

  const renderRows = (list: ServerDigestItem[]) =>
    list
      .map(
        (item) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;font-weight:600;color:#374151;white-space:nowrap;">
            ${escapeHtml(item.moduleLabel)}
          </td>
          <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:13px;color:#1D1E20;">
            <div style="font-weight:600;">${escapeHtml(item.title)}</div>
            ${item.subtitle ? `<div style="font-size:12px;color:#6B7280;margin-top:2px;">${escapeHtml(item.subtitle)}</div>` : ''}
          </td>
          <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;font-family:monospace;white-space:nowrap;text-align:right;color:${item.severity === 'warning' ? '#B45309' : '#E22322'};font-weight:700;">
            ${escapeHtml(item.dueDate)}<br/>
            <span style="font-weight:500;font-size:11px;">${escapeHtml(item.urgencyLabel)}</span>
          </td>
        </tr>`
      )
      .join('');

  const dateLabel = new Date(params.generatedAtIso).toLocaleString('pl-PL', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return `<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <title>ADD Panel — Raport terminów w tle</title>
</head>
<body style="margin:0;padding:24px;background-color:#F6F6F7;font-family:'DM Sans',Arial,sans-serif;color:#1D1E20;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="background:#333333;padding:20px 28px;border-bottom:3px solid #E22322;">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="color:#FFFFFF;font-size:20px;font-weight:700;letter-spacing:-0.02em;">
              <span style="color:#E22322;">add</span> Panel
            </td>
            <td style="color:#D1D5DB;font-size:12px;text-align:right;">
              Automatyczny raport terminów · ${escapeHtml(dateLabel)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:26px 28px;">
        <h1 style="margin:0 0 8px 0;font-size:19px;color:#1D1E20;">
          Podsumowanie pilnych terminów i zadań operacyjnych
        </h1>
        <p style="margin:0 0 20px 0;font-size:13px;color:#4B5563;line-height:1.5;">
          Wykryto <strong>${params.items.length}</strong> aktywnych pozycji wymagających uwagi
          (<span style="color:#E22322;font-weight:600;">${overdueItems.length} pilnych / po terminie</span>,
          <span style="color:#B45309;font-weight:600;">${warningItems.length} zbliżających się</span>).
        </p>

        ${
          params.items.length === 0
            ? `<div style="padding:18px;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:6px;font-size:13px;color:#374151;">
                Brak zaległych i zbliżających się terminów w monitorowanych modułach.
              </div>`
            : `<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E5E7EB;border-radius:6px;overflow:hidden;">
                <thead>
                  <tr style="background:#FAFAFB;">
                    <th style="padding:9px 12px;text-align:left;font-size:11px;color:#6B7280;border-bottom:1px solid #E5E7EB;">Moduł</th>
                    <th style="padding:9px 12px;text-align:left;font-size:11px;color:#6B7280;border-bottom:1px solid #E5E7EB;">Zadanie / Obiekt</th>
                    <th style="padding:9px 12px;text-align:right;font-size:11px;color:#6B7280;border-bottom:1px solid #E5E7EB;">Termin</th>
                  </tr>
                </thead>
                <tbody>
                  ${renderRows([...overdueItems, ...warningItems])}
                </tbody>
              </table>`
        }

        <p style="margin:22px 0 0 0;font-size:12px;color:#4B5563;line-height:1.5;">
          Wiadomość wysłana automatycznie przez harmonogram działający w tle systemu ADD Panel.
          ${params.appUrl ? `Panel: <a href="${escapeHtml(params.appUrl)}" style="color:#E22322;text-decoration:none;">${escapeHtml(params.appUrl)}</a>` : ''}
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function getBackgroundStatusPayload(memberPerms?: EffectivePermissions) {
  const scopedItems = memberPerms
    ? filterDigestItemsForMember(bgReminderState.items, memberPerms)
    : bgReminderState.items;
  const overdueCount = scopedItems.filter(
    (i) => i.severity === 'overdue' || i.severity === 'today'
  ).length;
  const hasAllStoredItemsVisible = !memberPerms || scopedItems.length === bgReminderState.items.length;
  const appUrl =
    process.env.APP_URL && /^https?:\/\//i.test(process.env.APP_URL) ? process.env.APP_URL : '';

  let scopedHtmlPreview: string | null = bgReminderState.lastHtmlPreview;
  if (memberPerms && !hasAllStoredItemsVisible) {
    scopedHtmlPreview =
      scopedItems.length > 0 && bgReminderState.lastHtmlPreview
        ? buildBackgroundDigestEmailHtml({
            items: scopedItems,
            generatedAtIso: bgReminderState.lastRunAt || new Date().toISOString(),
            appUrl,
          })
        : null;
  }

  return {
    smtpConfigured: isSmtpConfigured(),
    smtpHost: process.env.SMTP_HOST ? `${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587}` : null,
    enabled: bgReminderState.enabled,
    recipientEmail: bgReminderState.recipientEmail,
    ccEmail: bgReminderState.ccEmail,
    intervalHours: bgReminderState.intervalHours,
    sendHourLocal: bgReminderState.sendHourLocal,
    digestItemCount: scopedItems.length,
    overdueCount,
    lastRunAt: bgReminderState.lastRunAt,
    nextRunAt: bgReminderState.nextRunAt,
    lastDeliveryStatus: bgReminderState.lastDeliveryStatus,
    lastError: bgReminderState.lastError,
    lastHtmlPreview: scopedHtmlPreview,
    recentRuns: bgReminderState.recentRuns.slice(0, 10),
  };
}

async function executeBackgroundDigestDispatch(
  trigger: 'scheduled' | 'manual',
  opts?: {
    memberPerms?: EffectivePermissions;
    bearerToken?: string;
    checkEmailRevocationFn?: CheckEmailRevocationFn;
  }
): Promise<{
  ok: boolean;
  status: 'sent' | 'preview_logged' | 'failed' | 'skipped';
  note?: string;
  htmlPreview?: string;
}> {
  if (bgReminderState.inFlight) {
    return { ok: false, status: 'skipped', note: 'Wysyłka jest już w toku.' };
  }
  const cleanRecipient = bgReminderState.recipientEmail.trim().toLowerCase();
  const cleanCc = bgReminderState.ccEmail.trim().toLowerCase();
  if (!cleanRecipient || !SIMPLE_EMAIL_RE.test(cleanRecipient)) {
    return { ok: false, status: 'skipped', note: 'Brak poprawnego adresu odbiorcy.' };
  }

  for (const targetEmail of [cleanRecipient, cleanCc].filter(Boolean)) {
    if (revokedEmails.has(targetEmail)) {
      bgReminderState.enabled = false;
      bgReminderState.nextRunAt = null;
      return {
        ok: false,
        status: 'skipped',
        note: `Odbiorca (${targetEmail}) ma zawieszone konto w ADD Panel — wysyłka zablokowana.`,
      };
    }
    if (opts?.bearerToken && opts.checkEmailRevocationFn) {
      const revStatus = await opts.checkEmailRevocationFn({
        idToken: opts.bearerToken,
        email: targetEmail,
      });
      if (revStatus === 'revoked') {
        revokedEmails.add(targetEmail);
        bgReminderState.enabled = false;
        bgReminderState.nextRunAt = null;
        return {
          ok: false,
          status: 'skipped',
          note: `Odbiorca (${targetEmail}) ma zawieszone konto w ADD Panel — wysyłka zablokowana.`,
        };
      }
    }
  }

  const candidateItems = opts?.memberPerms
    ? filterDigestItemsForMember(bgReminderState.items, opts.memberPerms)
    : bgReminderState.items;

  const dispatchItems = candidateItems.filter(
    (item) => !item.dedupeKey || !sentMilestoneDedupeKeys.has(item.dedupeKey)
  );

  if (dispatchItems.length === 0 && (trigger === 'scheduled' || candidateItems.length > 0)) {
    const nowIso = new Date().toISOString();
    const skipNote =
      candidateItems.length > 0
        ? 'Wszystkie progi zostały już wcześniej wysłane — pominięto duplikat.'
        : 'Brak pilnych terminów — pominięto pustą wysyłkę.';
    bgReminderState.lastRunAt = nowIso;
    bgReminderState.lastDeliveryStatus = 'skipped';
    bgReminderState.lastError = null;
    bgReminderState.nextRunAt = computeNextBackgroundRunIso(
      bgReminderState.enabled,
      bgReminderState.recipientEmail,
      bgReminderState.intervalHours,
      bgReminderState.sendHourLocal,
      nowIso
    );
    bgReminderState.recentRuns.unshift({
      runAt: nowIso,
      recipient: bgReminderState.recipientEmail,
      itemCount: 0,
      status: 'skipped',
      trigger,
      note: skipNote,
    });
    bgReminderState.recentRuns = bgReminderState.recentRuns.slice(0, 20);
    return { ok: true, status: 'skipped', note: skipNote };
  }

  bgReminderState.inFlight = true;
  const nowIso = new Date().toISOString();
  const appUrl =
    process.env.APP_URL && /^https?:\/\//i.test(process.env.APP_URL) ? process.env.APP_URL : '';

  const overdueCount = dispatchItems.filter(
    (i) => i.severity === 'overdue' || i.severity === 'today'
  ).length;
  const subject =
    dispatchItems.length > 0
      ? `[ADD Panel] Raport terminów: ${overdueCount} pilnych / ${dispatchItems.length} łącznie`
      : `[ADD Panel] Raport terminów — brak zaległości`;

  const html = buildBackgroundDigestEmailHtml({
    items: dispatchItems,
    generatedAtIso: nowIso,
    appUrl,
  });

  const plainLines = dispatchItems.map(
    (i) => `- [${i.moduleLabel}] ${i.title} (${i.dueDate} · ${i.urgencyLabel})`
  );
  const text = `${subject}\n\n${plainLines.length > 0 ? plainLines.join('\n') : 'Brak zaległych i zbliżających się terminów.'}\n\nADD Panel`;

  const fromAddress = process.env.SMTP_FROM || 'ADD Panel <admin@add-firma.pl>';
  const mailOptions = {
    from: fromAddress,
    to: bgReminderState.recipientEmail,
    cc:
      bgReminderState.ccEmail && SIMPLE_EMAIL_RE.test(bgReminderState.ccEmail)
        ? bgReminderState.ccEmail
        : undefined,
    subject,
    text,
    html,
  };

  try {
    let status: 'sent' | 'preview_logged' = 'preview_logged';
    let note =
      'Brak skonfigurowanego SMTP_HOST/SMTP_USER/SMTP_PASS — wygenerowano podgląd RFC-2822 i zapisano w historii uruchomień.';

    if (isSmtpConfigured()) {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: process.env.SMTP_SECURE === 'true',
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });
      await transporter.sendMail(mailOptions);
      status = 'sent';
      note = `Wysłano przez SMTP (${process.env.SMTP_HOST}).`;
    } else {
      const previewTransport = nodemailer.createTransport({ jsonTransport: true });
      await previewTransport.sendMail(mailOptions);
    }

    let addedDedupeKey = false;
    for (const dispatched of dispatchItems) {
      if (dispatched.dedupeKey && !sentMilestoneDedupeKeys.has(dispatched.dedupeKey)) {
        sentMilestoneDedupeKeys.add(dispatched.dedupeKey);
        addedDedupeKey = true;
        if (sentMilestoneDedupeKeys.size > MAX_MILESTONE_DEDUPE_KEYS) {
          const oldest = sentMilestoneDedupeKeys.values().next().value;
          if (oldest) sentMilestoneDedupeKeys.delete(oldest);
        }
      }
    }
    if (addedDedupeKey) {
      persistMilestoneDedupeKeys(activeMilestoneDedupeStorePath);
    }

    bgReminderState.lastRunAt = nowIso;
    bgReminderState.lastDeliveryStatus = status;
    bgReminderState.lastError = null;
    bgReminderState.lastHtmlPreview = html;
    bgReminderState.nextRunAt = computeNextBackgroundRunIso(
      bgReminderState.enabled,
      bgReminderState.recipientEmail,
      bgReminderState.intervalHours,
      bgReminderState.sendHourLocal,
      nowIso
    );
    bgReminderState.recentRuns.unshift({
      runAt: nowIso,
      recipient: bgReminderState.recipientEmail,
      itemCount: dispatchItems.length,
      status,
      trigger,
      note,
    });
    bgReminderState.recentRuns = bgReminderState.recentRuns.slice(0, 20);
    return { ok: true, status, note, htmlPreview: html };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Błąd wysyłki raportu e-mail.';
    console.error('Background digest dispatch error:', err);
    bgReminderState.lastRunAt = nowIso;
    bgReminderState.lastDeliveryStatus = 'failed';
    bgReminderState.lastError = errMsg;
    bgReminderState.lastHtmlPreview = html;
    bgReminderState.recentRuns.unshift({
      runAt: nowIso,
      recipient: bgReminderState.recipientEmail,
      itemCount: dispatchItems.length,
      status: 'failed',
      trigger,
      note: errMsg,
    });
    bgReminderState.recentRuns = bgReminderState.recentRuns.slice(0, 20);
    return { ok: false, status: 'failed', note: errMsg, htmlPreview: html };
  } finally {
    bgReminderState.inFlight = false;
  }
}

function createBackgroundHandlers(deps: ServerAppDeps = {}) {
  const projectId = deps.projectId ?? FIREBASE_PROJECT_ID;
  const databaseId = deps.databaseId ?? FIRESTORE_DATABASE_ID;
  const checkEmailRevocationFn: CheckEmailRevocationFn =
    deps.checkEmailRevocationStatus ??
    (({ idToken, email }) =>
      checkMemberRevocationStatus({
        projectId,
        databaseId,
        idToken,
        email,
      }));

  const handleGetBackgroundStatus: express.RequestHandler = (req: AuthenticatedRequest, res) => {
    res.json(getBackgroundStatusPayload(req.authMember));
  };

  const handlePostBackgroundSync: express.RequestHandler = async (
    req: AuthenticatedRequest,
    res
  ) => {
    const { enabled, recipientEmail, ccEmail, intervalHours, sendHourLocal, items } = req.body || {};
    const memberPerms = req.authMember!;

    const cleanRecipient = typeof recipientEmail === 'string' ? recipientEmail.trim().slice(0, 160) : '';
    const cleanCc = typeof ccEmail === 'string' ? ccEmail.trim().slice(0, 160) : '';

    if (cleanRecipient && !SIMPLE_EMAIL_RE.test(cleanRecipient)) {
      res.status(400).json({ error: 'Podaj poprawny adres e-mail odbiorcy raportu w tle.' });
      return;
    }
    if (cleanCc && !SIMPLE_EMAIL_RE.test(cleanCc)) {
      res.status(400).json({ error: 'Podaj poprawny adres DW (CC) lub pozostaw puste.' });
      return;
    }

    for (const targetEmail of [cleanRecipient.toLowerCase(), cleanCc.toLowerCase()].filter(Boolean)) {
      if (revokedEmails.has(targetEmail)) {
        res.status(403).json({
          error: 'Odbiorca harmonogramu ma zawieszone konto pracownika w ADD Panel.',
        });
        return;
      }
      if (
        req.authBearerToken &&
        (memberPerms.canManageTeam ||
          memberPerms.canManageRoles ||
          memberPerms.isBootstrappedAdmin ||
          targetEmail === req.authUser?.email?.toLowerCase())
      ) {
        const revStatus = await checkEmailRevocationFn({
          idToken: req.authBearerToken,
          email: targetEmail,
        });
        if (revStatus === 'revoked') {
          revokedEmails.add(targetEmail);
          res.status(403).json({
            error: 'Odbiorca harmonogramu ma zawieszone konto pracownika w ADD Panel.',
          });
          return;
        }
      }
    }

    const safeInterval = Number.isFinite(Number(intervalHours))
      ? Math.max(1, Math.min(168, Math.round(Number(intervalHours))))
      : 24;
    const safeHour = Number.isFinite(Number(sendHourLocal))
      ? Math.max(0, Math.min(23, Math.round(Number(sendHourLocal))))
      : 8;

    const rawItems: ServerDigestItem[] = Array.isArray(items)
      ? items
          .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
          .slice(0, 80)
          .map((it): ServerDigestItem | null => {
            const moduleKey = resolveDigestModuleKey(it.moduleKey, it.moduleLabel);
            if (!moduleKey) return null;
            const sev =
              it.severity === 'overdue' || it.severity === 'today' ? it.severity : 'warning';
            return {
              moduleKey,
              moduleLabel: String(it.moduleLabel || 'ADD').trim().slice(0, 40),
              title: String(it.title || 'Zadanie').trim().slice(0, 160),
              subtitle: String(it.subtitle || '').trim().slice(0, 180),
              dueDate: String(it.dueDate || '').trim().slice(0, 20),
              urgencyLabel: String(it.urgencyLabel || '').trim().slice(0, 60),
              severity: sev,
              dedupeKey:
                typeof it.dedupeKey === 'string' && it.dedupeKey.trim()
                  ? it.dedupeKey.trim().slice(0, 120)
                  : undefined,
            };
          })
          .filter((it): it is ServerDigestItem => it !== null)
      : [];

    // Strip any items from modules caller cannot `.view` & scrub contract currency without finance permission
    const scopedItems = filterDigestItemsForMember(rawItems, memberPerms);

    bgReminderState.enabled = Boolean(enabled) && Boolean(cleanRecipient);
    bgReminderState.recipientEmail = cleanRecipient;
    bgReminderState.ccEmail = cleanCc;
    bgReminderState.intervalHours = safeInterval;
    bgReminderState.sendHourLocal = safeHour;
    bgReminderState.items = scopedItems;
    bgReminderState.lastHtmlPreview = null;
    bgReminderState.nextRunAt = computeNextBackgroundRunIso(
      bgReminderState.enabled,
      bgReminderState.recipientEmail,
      bgReminderState.intervalHours,
      bgReminderState.sendHourLocal,
      bgReminderState.lastRunAt
    );

    res.json({ ok: true, status: getBackgroundStatusPayload(memberPerms) });
  };

  const handlePostBackgroundSendNow: express.RequestHandler = async (
    req: AuthenticatedRequest,
    res
  ) => {
    const result = await executeBackgroundDigestDispatch('manual', {
      memberPerms: req.authMember,
      bearerToken: req.authBearerToken,
      checkEmailRevocationFn,
    });
    const httpStatus = result.ok ? 200 : result.note?.includes('zawieszone konto') ? 403 : 400;
    res.status(httpStatus).json({
      ...result,
      statusPayload: getBackgroundStatusPayload(req.authMember),
    });
  };

  return {
    handleGetBackgroundStatus,
    handlePostBackgroundSync,
    handlePostBackgroundSendNow,
  };
}

// ============================================================================
// Express App Factory & Server Boot
// ============================================================================

export function createServerApp(deps: ServerAppDeps = {}): express.Express {
  if (deps.resetStateForTests) {
    pushSubscriptions.clear();
    revokedUserIds.clear();
    revokedEmails.clear();
    sentMilestoneDedupeKeys.clear();
    bgReminderState.enabled = false;
    bgReminderState.recipientEmail = '';
    bgReminderState.ccEmail = '';
    bgReminderState.items = [];
    bgReminderState.lastRunAt = null;
    bgReminderState.nextRunAt = null;
    bgReminderState.lastDeliveryStatus = null;
    bgReminderState.lastError = null;
    bgReminderState.lastHtmlPreview = null;
    bgReminderState.recentRuns = [];
    bgReminderState.inFlight = false;
  }

  activeMilestoneDedupeStorePath = resolveMilestoneDedupeStorePath(deps);
  loadMilestoneDedupeKeys(activeMilestoneDedupeStorePath);

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const requireAuthenticatedUser = createRequireAuthenticatedUser(deps);
  const {
    handleGetNotificationsConfig,
    handlePostPushSubscribe,
    handlePostPushSend,
    handlePostSendReminderEmail,
  } = createNotificationHandlers(deps);
  const {
    handleGetBackgroundStatus,
    handlePostBackgroundSync,
    handlePostBackgroundSendNow,
  } = createBackgroundHandlers(deps);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'add-administration' });
  });

  app.get(
    '/api/notifications/config',
    requireAuthenticatedUser,
    configRateLimiter,
    handleGetNotificationsConfig
  );

  app.post(
    '/api/push/subscribe',
    requireAuthenticatedUser,
    requireMemberPermission(
      (m) => m.modules.fleet.view,
      'Subskrypcja powiadomień push modułu Flota wymaga uprawnienia fleet.view.'
    ),
    notifyRateLimiter,
    handlePostPushSubscribe
  );

  app.post(
    '/api/push/send',
    requireAuthenticatedUser,
    requireMemberPermission(
      (m) => m.modules.fleet.view && (m.modules.fleet.edit || m.modules.fleet.create),
      'Brak uprawnień do wysyłania powiadomień push modułu Flota.'
    ),
    notifyRateLimiter,
    handlePostPushSend
  );

  app.post(
    '/api/reminders/send-email',
    requireAuthenticatedUser,
    requireMemberPermission(
      (m) => m.modules.fleet.view && (m.modules.fleet.edit || m.modules.fleet.create),
      'Brak uprawnień do wysyłania powiadomień e-mail modułu Flota.'
    ),
    notifyRateLimiter,
    handlePostSendReminderEmail
  );

  app.post(
    '/api/support/parse-email',
    requireAuthenticatedUser,
    requireMemberPermission(
      (m) => m.modules.support.view && (m.modules.support.create || m.modules.support.edit),
      'Brak uprawnień do tworzenia lub edycji zgłoszeń w module Wsparcie.'
    ),
    aiRateLimiter,
    handlePostSupportParseEmail
  );

  app.post(
    '/api/sales/parse-offer',
    requireAuthenticatedUser,
    requireMemberPermission(
      (m) => m.modules.sales.view && (m.modules.sales.create || m.modules.sales.edit),
      'Brak uprawnień do tworzenia lub edycji ofert w module Handel.'
    ),
    aiRateLimiter,
    handlePostSalesParseOffer
  );

  app.post(
    '/api/sales/parse-catalog-item',
    requireAuthenticatedUser,
    requireMemberPermission(
      (m) => m.modules.sales.view && m.canManageCatalog,
      'Brak uprawnień do zarządzania katalogiem urządzeń w module Handel.'
    ),
    aiRateLimiter,
    handlePostSalesParseCatalogItem
  );

  app.get(
    '/api/reminders/background-status',
    requireAuthenticatedUser,
    requireMemberPermission(
      (m) => m.canManageScheduler,
      'Raport terminów w tle wymaga uprawnienia admin.manage_scheduler.'
    ),
    configRateLimiter,
    handleGetBackgroundStatus
  );

  app.post(
    '/api/reminders/background-sync',
    requireAuthenticatedUser,
    requireMemberPermission(
      (m) => m.canManageScheduler,
      'Konfiguracja harmonogramu w tle wymaga uprawnienia admin.manage_scheduler.'
    ),
    notifyRateLimiter,
    handlePostBackgroundSync
  );

  app.post(
    '/api/reminders/background-send-now',
    requireAuthenticatedUser,
    requireMemberPermission(
      (m) => m.canManageScheduler,
      'Ręczne uruchomienie raportu w tle wymaga uprawnienia admin.manage_scheduler.'
    ),
    notifyRateLimiter,
    handlePostBackgroundSendNow
  );

  // Authenticated catch-all for any unknown /api/* path (returns JSON 401/403/404 instead of SPA HTML)
  app.all('/api/*', requireAuthenticatedUser, (_req, res) => {
    res.status(404).json({ error: 'Nieznany punkt końcowy API.' });
  });

  return app;
}

// ============================================================================
// Vite Middleware (Dev) & Static Serving (Prod)
// ============================================================================

async function startServer() {
  const app = createServerApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ADD Panel server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VITEST) {
  // Background tick every 60 seconds (works even when all browser tabs are closed)
  const backgroundSchedulerTimer = setInterval(() => {
    if (!bgReminderState.enabled || !bgReminderState.recipientEmail || !bgReminderState.nextRunAt) {
      return;
    }
    const dueMs = new Date(bgReminderState.nextRunAt).getTime();
    if (Number.isFinite(dueMs) && Date.now() >= dueMs) {
      void executeBackgroundDigestDispatch('scheduled');
    }
  }, 60_000);
  if (typeof backgroundSchedulerTimer.unref === 'function') {
    backgroundSchedulerTimer.unref();
  }

  void startServer();
}
