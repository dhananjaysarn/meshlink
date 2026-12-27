//! Sealed-sender payload, byte-compatible with sim/sealed.py.
//! payload = eph_pub(32) | nonce(12) | AEAD( sender_card(128) | sig(64) | body ), key = HKDF-SHA256(salt=eph_pub, ikm=X25519(eph, dest_dh), info="mlp1-sealed")
//! AAD = ptype | packet_id | dest | expiry(be u64). Sender-ephemeral: no forward secrecy against later theft of the recipient static key.
use crate::identity::{verify_card, Identity, CARD_LEN};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Key, Nonce};
use ed25519_dalek::{Signature, Signer, Verifier, VerifyingKey};
use hkdf::Hkdf;
use rand_core::{OsRng, RngCore};
use sha2::Sha256;
use x25519_dalek::{PublicKey, StaticSecret};

pub const OVERHEAD: usize = 32 + 12 + CARD_LEN + 64 + 16; // 252

#[derive(Debug, PartialEq)]
pub enum SealError { Short, Auth, BadCard, BadSig }

fn aad(ptype: u8, pid: &[u8; 16], dest: &[u8; 8], expiry: u64) -> Vec<u8> {
    let mut a = vec![ptype]; a.extend_from_slice(pid); a.extend_from_slice(dest); a.extend_from_slice(&expiry.to_be_bytes()); a
}
fn derive(shared: &[u8; 32], eph: &[u8]) -> Key {
    let mut okm = [0u8; 32];
    Hkdf::<Sha256>::new(Some(eph), shared).expand(b"mlp1-sealed", &mut okm).unwrap();
    *Key::from_slice(&okm)
}

pub fn seal(sender: &Identity, dest_dh_pub: &[u8; 32], body: &[u8], ptype: u8, pid: &[u8; 16], dest: &[u8; 8], expiry: u64) -> Vec<u8> {
    seal_with(sender, dest_dh_pub, body, ptype, pid, dest, expiry, StaticSecret::random_from_rng(OsRng))
}

pub fn seal_with(sender: &Identity, dest_dh_pub: &[u8; 32], body: &[u8], ptype: u8, pid: &[u8; 16], dest: &[u8; 8], expiry: u64, eph: StaticSecret) -> Vec<u8> {
    let ep = PublicKey::from(&eph);
    let a = aad(ptype, pid, dest, expiry);
    let mut sm = b"mlp1-sealed-sig".to_vec(); sm.extend_from_slice(&a); sm.extend_from_slice(body);
    let sig = sender.sign.sign(&sm);
    let mut pt = sender.card().to_vec(); pt.extend_from_slice(&sig.to_bytes()); pt.extend_from_slice(body);
    let shared = eph.diffie_hellman(&PublicKey::from(*dest_dh_pub));
    let mut nonce = [0u8; 12]; OsRng.fill_bytes(&mut nonce);
    let ct = ChaCha20Poly1305::new(&derive(shared.as_bytes(), ep.as_bytes()))
        .encrypt(Nonce::from_slice(&nonce), Payload { msg: &pt, aad: &a }).unwrap();
    let mut out = ep.as_bytes().to_vec(); out.extend_from_slice(&nonce); out.extend_from_slice(&ct); out
}

/// Returns (sender_sign_pub, sender_dh_pub, body). The caller decides whether the sender is a trusted contact.
pub fn open(rcpt: &Identity, payload: &[u8], ptype: u8, pid: &[u8; 16], dest: &[u8; 8], expiry: u64) -> Result<([u8; 32], [u8; 32], Vec<u8>), SealError> {
    if payload.len() < OVERHEAD { return Err(SealError::Short); }
    let (ep, rest) = payload.split_at(32); let (nonce, ct) = rest.split_at(12);
    let a = aad(ptype, pid, dest, expiry);
    let epk: [u8; 32] = ep.try_into().unwrap();
    let shared = rcpt.dh.diffie_hellman(&PublicKey::from(epk));
    let pt = ChaCha20Poly1305::new(&derive(shared.as_bytes(), ep))
        .decrypt(Nonce::from_slice(nonce), Payload { msg: ct, aad: &a }).map_err(|_| SealError::Auth)?;
    let (card, rest) = pt.split_at(CARD_LEN); let (sig, body) = rest.split_at(64);
    let (sp, dp) = verify_card(card).ok_or(SealError::BadCard)?;
    let vk = VerifyingKey::from_bytes(&sp).map_err(|_| SealError::BadCard)?;
    let sig = Signature::from_slice(sig).map_err(|_| SealError::BadSig)?;
    let mut sm = b"mlp1-sealed-sig".to_vec(); sm.extend_from_slice(&a); sm.extend_from_slice(body);
    vk.verify(&sm, &sig).map_err(|_| SealError::BadSig)?;
    Ok((sp, dp, body.to_vec()))
}

#[cfg(test)]
mod tests {
    use super::*;
    const PID: [u8; 16] = [7; 16]; const DEST: [u8; 8] = [9; 8];
    fn ids() -> (Identity, Identity, Identity) { (Identity::generate(), Identity::generate(), Identity::generate()) }
    fn dh_pub(i: &Identity) -> [u8; 32] { *PublicKey::from(&i.dh).as_bytes() }

    #[test] fn roundtrip_hides_sender_on_wire() {
        let (a, _b, c) = ids(); let p = seal(&a, &dh_pub(&c), b"hello", 1, &PID, &DEST, 99);
        let (sp, dp, body) = open(&c, &p, 1, &PID, &DEST, 99).unwrap();
        assert_eq!((sp, dp, body.as_slice()), (*a.sign.verifying_key().as_bytes(), dh_pub(&a), b"hello".as_ref()));
        assert!(!p.windows(32).any(|w| w == a.sign.verifying_key().as_bytes()));
    }
    #[test] fn other_party_cannot_open() { let (a, b, c) = ids(); let p = seal(&a, &dh_pub(&c), b"x", 1, &PID, &DEST, 99); assert_eq!(open(&b, &p, 1, &PID, &DEST, 99), Err(SealError::Auth)); }
    #[test] fn header_binding() {
        let (a, _b, c) = ids(); let p = seal(&a, &dh_pub(&c), b"x", 1, &PID, &DEST, 99);
        assert!(open(&c, &p, 1, &[8; 16], &DEST, 99).is_err()); assert!(open(&c, &p, 1, &PID, &[1; 8], 99).is_err());
        assert!(open(&c, &p, 1, &PID, &DEST, 100).is_err()); assert!(open(&c, &p, 5, &PID, &DEST, 99).is_err());
    }
    #[test] fn tamper_and_short() {
        let (a, _b, c) = ids(); let mut p = seal(&a, &dh_pub(&c), b"x", 1, &PID, &DEST, 99);
        let n = p.len(); p[n - 1] ^= 1; assert_eq!(open(&c, &p, 1, &PID, &DEST, 99), Err(SealError::Auth));
        assert_eq!(open(&c, &[0u8; 50], 1, &PID, &DEST, 99), Err(SealError::Short));
    }
    #[test] fn overhead_is_252() { let (a, _b, c) = ids(); assert_eq!(seal(&a, &dh_pub(&c), b"", 1, &PID, &DEST, 1).len(), 252); assert_eq!(OVERHEAD, 252); }
}
