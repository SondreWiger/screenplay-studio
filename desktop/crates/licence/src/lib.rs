//! Northem Pro on the desktop.
//!
//! The web apps check licence codes with an HMAC secret (`src/lib/licence.ts`).
//! An open-source desktop app cannot hold that secret: anyone could read it out
//! of the source and mint Pro for themselves. So the desktop never decides Pro on
//! its own word. It holds an **entitlement**: a short token the server signs with
//! an Ed25519 private key after checking the account (`/api/desktop/entitlement`).
//! The app checks the signature with the public key baked in here, offline.
//!
//! Format: `NE1.<base64url(JSON payload)>.<base64url(signature over "NE1.<payload>")>`
//!
//! What this protects and what it does not, honestly:
//! - Nobody can forge an entitlement without the private key, which never leaves
//!   the server.
//! - A fork can delete this check. That is fine: the Pro tools themselves are not
//!   in the public source (they ship only in official builds, see OPEN-CORE.md),
//!   and the production layer (locking, revisions, sides, watermarks) is enforced
//!   by the database as well (`sps_project_has_pro`).
//! - Tokens last 30 days, so Pro keeps working on a plane; the app refreshes
//!   when online. Lifetime grants (contributors) carry `lifetime: true`.

use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use base64::Engine;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};

pub const PREFIX: &str = "NE1";

/// Which app is asking. Matches the product keys of `src/lib/licence.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Product {
    Sps,
    Cinderra,
    Graphite,
    Castingcall,
}

impl Product {
    pub fn label(self) -> &'static str {
        match self {
            Product::Sps => "Screenplay Studio",
            Product::Cinderra => "Cinderra",
            Product::Graphite => "Graphite",
            Product::Castingcall => "CastingCall",
        }
    }
}

/// The Pro tools, by app. Writing, boards and notes stay free everywhere:
/// Pro is the professional layer on top (decided 2026-12-04 for SPS).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Feature {
    /// SPS: lock a draft, A-pages and scene numbers that never move.
    ProductionLock,
    /// SPS: coloured revision sets (blue, pink, yellow…).
    ColouredRevisions,
    /// SPS: sides pushed to cast and crew.
    SidesDistribution,
    /// SPS: watermarked PDFs per recipient.
    Watermarks,
    /// Cinderra: Pro board kinds and unlimited uploads.
    CinderraPro,
    /// Graphite: Pro databases and publishing.
    GraphitePro,
}

impl Feature {
    pub fn product(self) -> Product {
        match self {
            Feature::ProductionLock | Feature::ColouredRevisions | Feature::SidesDistribution | Feature::Watermarks => Product::Sps,
            Feature::CinderraPro => Product::Cinderra,
            Feature::GraphitePro => Product::Graphite,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entitlement {
    /// Format version, 1.
    pub v: u8,
    /// Key id, so keys can rotate without breaking tokens in the field.
    pub kid: String,
    /// Northem account id.
    pub sub: String,
    pub products: Vec<Product>,
    /// Unix seconds.
    pub iat: i64,
    pub exp: i64,
    /// A contributor's lifetime Pro: still refreshed, never lapses for payment.
    #[serde(default)]
    pub lifetime: bool,
}

impl Entitlement {
    pub fn covers(&self, p: Product) -> bool {
        self.products.contains(&p)
    }
    pub fn allows(&self, f: Feature) -> bool {
        self.covers(f.product())
    }
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum EntitlementError {
    #[error("not a Northem entitlement")]
    Malformed,
    #[error("signed with an unknown key ({0})")]
    UnknownKey(String),
    #[error("the signature does not match")]
    BadSignature,
    #[error("expired; sign in again to refresh Pro")]
    Expired,
    #[error("issued by a newer version of the app")]
    Version,
}

/// A public key the app trusts.
pub struct TrustedKey {
    pub kid: &'static str,
    pub key: [u8; 32],
    /// Sandbox keys unlock Pro in contributor builds only, never in releases.
    pub sandbox: bool,
}

/// Keys the official builds trust. The production key is filled in at release
/// (`NORTHEM_ENTITLEMENT_PUBLIC_KEY` at build time); the sandbox key is public
/// on purpose (`sandbox/README.md`): its private half is in the repo so
/// contributors can test Pro paths locally.
pub fn trusted_keys() -> Vec<TrustedKey> {
    let mut keys = vec![TrustedKey { kid: "sandbox-1", key: SANDBOX_PUBLIC_KEY, sandbox: true }];
    if let Some(hex) = option_env!("NORTHEM_ENTITLEMENT_PUBLIC_KEY") {
        if let Some(key) = decode_hex32(hex) {
            keys.push(TrustedKey { kid: "prod-1", key, sandbox: false });
        }
    }
    keys
}

/// Public half of the sandbox key (`sandbox/sandbox-entitlement-key.txt`).
pub const SANDBOX_PUBLIC_KEY: [u8; 32] = [
    0x8f, 0xc0, 0xed, 0x8e, 0xad, 0x97, 0xc6, 0x5d, 0x19, 0x56, 0x6b, 0x64, 0x8f, 0x88, 0x53, 0x82,
    0xf8, 0x6d, 0xd1, 0x02, 0x5e, 0x22, 0xea, 0x8b, 0x49, 0x2d, 0x8c, 0x16, 0x92, 0xb1, 0x35, 0x7c,
];

pub fn decode_hex32(s: &str) -> Option<[u8; 32]> {
    let s = s.trim();
    if s.len() != 64 {
        return None;
    }
    let mut out = [0u8; 32];
    for (i, b) in out.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

/// Checks a token. `allow_sandbox` is true only in contributor builds.
pub fn verify(token: &str, keys: &[TrustedKey], now: i64, allow_sandbox: bool) -> Result<Entitlement, EntitlementError> {
    let mut parts = token.trim().split('.');
    let (Some(prefix), Some(payload), Some(sig), None) = (parts.next(), parts.next(), parts.next(), parts.next()) else {
        return Err(EntitlementError::Malformed);
    };
    if prefix != PREFIX {
        return Err(EntitlementError::Malformed);
    }
    let body = B64.decode(payload).map_err(|_| EntitlementError::Malformed)?;
    let ent: Entitlement = serde_json::from_slice(&body).map_err(|_| EntitlementError::Malformed)?;
    if ent.v != 1 {
        return Err(EntitlementError::Version);
    }
    let key = keys
        .iter()
        .find(|k| k.kid == ent.kid && (allow_sandbox || !k.sandbox))
        .ok_or_else(|| EntitlementError::UnknownKey(ent.kid.clone()))?;
    let vk = VerifyingKey::from_bytes(&key.key).map_err(|_| EntitlementError::UnknownKey(ent.kid.clone()))?;
    let sig = B64.decode(sig).map_err(|_| EntitlementError::Malformed)?;
    let sig = Signature::from_slice(&sig).map_err(|_| EntitlementError::Malformed)?;
    vk.verify(format!("{PREFIX}.{payload}").as_bytes(), &sig).map_err(|_| EntitlementError::BadSignature)?;
    if ent.exp < now {
        return Err(EntitlementError::Expired);
    }
    Ok(ent)
}

/// Signs a token. Used by the sandbox tool and the tests; the production
/// signer is the server (`src/lib/entitlement.ts`).
pub fn sign(ent: &Entitlement, key: &ed25519_dalek::SigningKey) -> String {
    use ed25519_dalek::Signer;
    let payload = B64.encode(serde_json::to_vec(ent).expect("serialisable"));
    let msg = format!("{PREFIX}.{payload}");
    let sig = key.sign(msg.as_bytes());
    format!("{msg}.{}", B64.encode(sig.to_bytes()))
}

/// What the app shows and gates on.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProStatus {
    pub pro: bool,
    pub lifetime: bool,
    pub expires: Option<i64>,
    pub reason: Option<String>,
}

pub fn status(token: Option<&str>, product: Product, now: i64, allow_sandbox: bool) -> ProStatus {
    let Some(token) = token else {
        return ProStatus { reason: Some("Not signed in to Pro".into()), ..Default::default() };
    };
    match verify(token, &trusted_keys(), now, allow_sandbox) {
        Ok(e) if e.covers(product) => ProStatus { pro: true, lifetime: e.lifetime, expires: Some(e.exp), reason: None },
        Ok(_) => ProStatus { reason: Some(format!("Your Pro does not include {}", product.label())), ..Default::default() },
        Err(err) => ProStatus { reason: Some(err.to_string()), ..Default::default() },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::SigningKey;

    fn ent(kid: &str, exp: i64) -> Entitlement {
        Entitlement { v: 1, kid: kid.into(), sub: "u1".into(), products: vec![Product::Sps, Product::Cinderra], iat: 0, exp, lifetime: false }
    }

    #[test]
    fn round_trip_and_tamper() {
        let sk = SigningKey::generate(&mut rand::rngs::OsRng);
        let keys = [TrustedKey { kid: "k", key: sk.verifying_key().to_bytes(), sandbox: false }];
        let tok = sign(&ent("k", 100), &sk);
        let e = verify(&tok, &keys, 50, false).unwrap();
        assert!(e.allows(Feature::Watermarks) && e.allows(Feature::CinderraPro) && !e.allows(Feature::GraphitePro));
        assert_eq!(verify(&tok, &keys, 101, false), Err(EntitlementError::Expired));
        // Upgrade yourself to Graphite by editing the payload: refused.
        let mut forged = ent("k", 100);
        forged.products.push(Product::Graphite);
        let forged_payload = B64.encode(serde_json::to_vec(&forged).unwrap());
        let sig = tok.rsplit('.').next().unwrap();
        assert_eq!(verify(&format!("NE1.{forged_payload}.{sig}"), &keys, 50, false), Err(EntitlementError::BadSignature));
    }

    #[test]
    fn sandbox_tokens_only_in_contributor_builds() {
        let sk = SigningKey::from_bytes(&SANDBOX_SECRET_FOR_TESTS);
        assert_eq!(sk.verifying_key().to_bytes(), SANDBOX_PUBLIC_KEY);
        let tok = sign(&ent("sandbox-1", i64::MAX), &sk);
        assert!(verify(&tok, &trusted_keys(), 0, true).is_ok());
        assert!(matches!(verify(&tok, &trusted_keys(), 0, false), Err(EntitlementError::UnknownKey(_))));
    }

    /// The published sandbox private key (also in `sandbox/`). Public on purpose.
    const SANDBOX_SECRET_FOR_TESTS: [u8; 32] = *b"northem-sandbox-entitlement-key!";
}
