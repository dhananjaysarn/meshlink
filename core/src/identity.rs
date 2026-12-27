//! Signed contact card (matches sim/identity.py): sign_pub(32) | dh_pub(32) | sig(64) over "mlp1-card"||dh_pub.
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use rand_core::OsRng;
use sha2::{Digest, Sha256};
use x25519_dalek::{PublicKey, StaticSecret};

pub const CARD_LEN: usize = 128;

pub struct Identity { pub sign: SigningKey, pub dh: StaticSecret }

impl Identity {
    pub fn generate() -> Self { Identity { sign: SigningKey::generate(&mut OsRng), dh: StaticSecret::random_from_rng(OsRng) } }
    pub fn card(&self) -> [u8; CARD_LEN] {
        let dh_pub = PublicKey::from(&self.dh);
        let mut msg = b"mlp1-card".to_vec(); msg.extend_from_slice(dh_pub.as_bytes());
        let sig = self.sign.sign(&msg);
        let mut c = [0u8; CARD_LEN];
        c[..32].copy_from_slice(self.sign.verifying_key().as_bytes());
        c[32..64].copy_from_slice(dh_pub.as_bytes());
        c[64..].copy_from_slice(&sig.to_bytes());
        c
    }
}

/// Returns (sign_pub, dh_pub) if the card is well-formed and correctly signed.
pub fn verify_card(card: &[u8]) -> Option<([u8; 32], [u8; 32])> {
    if card.len() != CARD_LEN { return None; }
    let sp: [u8; 32] = card[..32].try_into().ok()?;
    let dp: [u8; 32] = card[32..64].try_into().ok()?;
    let sig = Signature::from_slice(&card[64..]).ok()?;
    let vk = VerifyingKey::from_bytes(&sp).ok()?;
    let mut msg = b"mlp1-card".to_vec(); msg.extend_from_slice(&dp);
    vk.verify(&msg, &sig).ok()?;
    Some((sp, dp))
}

pub fn fingerprint(card: &[u8]) -> String {
    let h = Sha256::digest(&card[..64.min(card.len())]);
    h.iter().take(10).map(|b| format!("{:02x}", b)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn card_verifies() { let id = Identity::generate(); assert!(verify_card(&id.card()).is_some()); }
    #[test] fn tamper_rejected() { let id = Identity::generate(); let mut c = id.card(); c[40] ^= 1; assert!(verify_card(&c).is_none()); }
    #[test] fn swapped_dh_rejected() {
        let a = Identity::generate(); let m = Identity::generate();
        let mut c = a.card(); c[32..64].copy_from_slice(m.card()[32..64].as_ref()); assert!(verify_card(&c).is_none());
    }
    #[test] fn short_rejected() { assert!(verify_card(&[0u8; 10]).is_none()); }
}

impl Identity {
    /// Deterministic identity from two 32-byte seeds (tests / interop vectors only; real keys come from OsRng + Keystore).
    pub fn from_seeds(sign_seed: [u8; 32], dh_seed: [u8; 32]) -> Self {
        Identity { sign: SigningKey::from_bytes(&sign_seed), dh: StaticSecret::from(dh_seed) }
    }
}
