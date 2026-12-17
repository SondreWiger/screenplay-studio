//! A token signed by the website (`src/lib/entitlement.ts`) verifies here, and
//! the Rust signer makes the same bytes.

use northem_licence::*;

#[test]
fn website_token_verifies_and_signs_identically() {
    let raw = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../docs/entitlement-vectors.json")).unwrap();
    let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let token = v["token"].as_str().unwrap();
    let ent = verify(token, &trusted_keys(), 1_800_000_000, true).expect("website token verifies");
    assert_eq!(ent, serde_json::from_value::<Entitlement>(v["entitlement"].clone()).unwrap());
    assert!(ent.allows(Feature::SidesDistribution));
    let seed: [u8; 32] = b"northem-sandbox-entitlement-key!".to_owned();
    assert_eq!(sign(&ent, &ed25519_dalek::SigningKey::from_bytes(&seed)), token);
    // Never in a release build.
    assert!(verify(token, &trusted_keys(), 1_800_000_000, false).is_err());
}
