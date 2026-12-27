//! Noise_XX_25519_ChaChaPoly_SHA256 session via `snow` (replaces the STS-style placeholder in sim/session.py).
//! Note: Noise transport mode gives per-message keys; re-handshake periodically for rekeying/forward secrecy of the whole session.
use snow::{Builder, HandshakeState, TransportState};

const PATTERN: &str = "Noise_XX_25519_ChaChaPoly_SHA256";
pub const MAX_MSG: usize = 65535;

pub fn keypair() -> snow::Keypair { Builder::new(PATTERN.parse().unwrap()).generate_keypair().unwrap() }

pub fn initiator(static_priv: &[u8]) -> HandshakeState {
    Builder::new(PATTERN.parse().unwrap()).local_private_key(static_priv).build_initiator().unwrap()
}
pub fn responder(static_priv: &[u8]) -> HandshakeState {
    Builder::new(PATTERN.parse().unwrap()).local_private_key(static_priv).build_responder().unwrap()
}

/// Run the 3-message XX handshake in memory; returns both transports and the peers' static keys (for pinning/verification).
pub fn handshake(mut i: HandshakeState, mut r: HandshakeState) -> Result<(TransportState, TransportState, Vec<u8>, Vec<u8>), snow::Error> {
    let (mut a, mut b) = (vec![0u8; MAX_MSG], vec![0u8; MAX_MSG]);
    let n = i.write_message(&[], &mut a)?; r.read_message(&a[..n], &mut b)?;
    let n = r.write_message(&[], &mut a)?; i.read_message(&a[..n], &mut b)?;
    let n = i.write_message(&[], &mut a)?; r.read_message(&a[..n], &mut b)?;
    let rs = i.get_remote_static().unwrap().to_vec(); // responder's static as seen by initiator
    let is = r.get_remote_static().unwrap().to_vec();
    Ok((i.into_transport_mode()?, r.into_transport_mode()?, rs, is))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn xx_roundtrip_and_pinning() {
        let (ka, kb) = (keypair(), keypair());
        let (mut ta, mut tb, seen_b, seen_a) = handshake(initiator(&ka.private), responder(&kb.private)).unwrap();
        assert_eq!(seen_b, kb.public); assert_eq!(seen_a, ka.public);
        let mut ct = vec![0u8; 1024]; let mut pt = vec![0u8; 1024];
        let n = ta.write_message(b"hello", &mut ct).unwrap();
        let m = tb.read_message(&ct[..n], &mut pt).unwrap();
        assert_eq!(&pt[..m], b"hello");
    }
    #[test] fn tamper_and_replay_rejected() {
        let (ka, kb) = (keypair(), keypair());
        let (mut ta, mut tb, _, _) = handshake(initiator(&ka.private), responder(&kb.private)).unwrap();
        let mut ct = vec![0u8; 1024]; let mut pt = vec![0u8; 1024];
        let n = ta.write_message(b"x", &mut ct).unwrap();
        let mut bad = ct[..n].to_vec(); bad[n - 1] ^= 1;
        assert!(tb.read_message(&bad, &mut pt).is_err());
        assert!(tb.read_message(&ct[..n], &mut pt).is_ok());
        assert!(tb.read_message(&ct[..n], &mut pt).is_err()); // replay (nonce already used)
    }
}
