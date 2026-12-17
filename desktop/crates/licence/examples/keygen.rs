//! Makes the production entitlement key pair.
//!
//!   cargo run -p northem-licence --example keygen
//!
//! Put the private seed in the website's NORTHEM_ENTITLEMENT_KEY (Vercel, never
//! in git) and build release apps with NORTHEM_ENTITLEMENT_PUBLIC_KEY set to the
//! public key.

use base64::Engine;

fn main() {
    let sk = ed25519_dalek::SigningKey::generate(&mut rand::rngs::OsRng);
    let public: String = sk.verifying_key().to_bytes().iter().map(|b| format!("{b:02x}")).collect();
    println!("NORTHEM_ENTITLEMENT_KEY={}", base64::engine::general_purpose::STANDARD.encode(sk.to_bytes()));
    println!("NORTHEM_ENTITLEMENT_PUBLIC_KEY={public}");
}
