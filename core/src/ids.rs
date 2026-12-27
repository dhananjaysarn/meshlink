//! MeshLink IDs, byte-compatible with sim/ids.py: ML-XXXX-XXXX-XXXX-XXXX-XXXX-CC (100-bit hash of the signing key + 10-bit typo check).
//! An ID is not secret and not proof of identity by itself; match it against a verified contact card.
use sha2::{Digest, Sha256};

const ALPHA: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

fn b32(data: &[u8]) -> String {
    let (mut out, mut acc, mut bits) = (String::new(), 0u32, 0u32);
    for &b in data {
        acc = (acc << 8) | b as u32; bits += 8;
        while bits >= 5 { bits -= 5; out.push(ALPHA[((acc >> bits) & 31) as usize] as char); }
    }
    if bits > 0 { out.push(ALPHA[((acc << (5 - bits)) & 31) as usize] as char); }
    out
}

fn chk(prefix: &str, body: &str) -> String {
    let mut h = Sha256::new(); h.update(b"mlp1-id-chk"); h.update(prefix.as_bytes()); h.update(body.as_bytes());
    b32(&h.finalize()[..2])[..2].to_string()
}

pub fn format_id(prefix: &str, body: &str) -> String {
    let groups: Vec<&str> = (0..20).step_by(4).map(|i| &body[i..i + 4]).collect();
    format!("{}-{}-{}", prefix, groups.join("-"), chk(prefix, body))
}

pub fn user_id(sign_pub: &[u8; 32]) -> String {
    let mut h = Sha256::new(); h.update(b"mlp1-id"); h.update(sign_pub);
    format_id("ML", &b32(&h.finalize()[..13])[..20])
}

/// Returns the 20-char body if prefix, charset, length and checksum are all valid.
pub fn parse_id(text: &str, prefix: &str) -> Option<String> {
    let t: String = text.to_uppercase().chars().filter(|c| !c.is_whitespace() && *c != '-' && *c != '_').collect();
    if !t.starts_with(prefix) || t.len() != prefix.len() + 22 { return None; }
    let rest = &t[prefix.len()..];
    let (body, c) = rest.split_at(20);
    if !rest.bytes().all(|b| ALPHA.contains(&b)) || c != chk(prefix, body) { return None; }
    Some(body.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn roundtrip_and_normalise() {
        let id = user_id(&[5u8; 32]);
        assert!(id.starts_with("ML-")); assert_eq!(id.len(), 3 + 24 + 3);
        let body = parse_id(&id, "ML").unwrap();
        assert_eq!(parse_id(&id.to_lowercase().replace('-', " "), "ML"), Some(body));
    }
    #[test] fn rejects_bad() {
        let id = user_id(&[5u8; 32]);
        assert!(parse_id("ML-AAAA", "ML").is_none()); assert!(parse_id(&id, "MG").is_none());
        let mut bad = id.clone().into_bytes(); let n = bad.len() - 1; bad[n] = if bad[n] == b'A' { b'B' } else { b'A' };
        assert!(parse_id(std::str::from_utf8(&bad).unwrap(), "ML").is_none());
    }
    #[test] fn distinct_keys_distinct_ids() { assert_ne!(user_id(&[1u8; 32]), user_id(&[2u8; 32])); }
}
