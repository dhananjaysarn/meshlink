//! MLP/1 packet header + payload. See docs/protocol.md.
pub const MAGIC: [u8; 2] = *b"ML";
pub const VERSION: u8 = 1;
pub const HEADER_LEN: usize = 40;
pub const MAX_PAYLOAD: usize = 1200;

#[derive(Debug, PartialEq)]
pub enum PacketError { TooShort, BadMagic, BadVersion, BadLength, PayloadTooLarge }

#[derive(Debug, Clone, PartialEq)]
pub struct Packet {
    pub ptype: u8,
    pub priority: u8,
    pub hop_limit: u8,
    pub packet_id: [u8; 16],
    pub dest: [u8; 8],
    pub expiry: u64,
    pub payload: Vec<u8>,
}

impl Packet {
    pub fn encode(&self) -> Result<Vec<u8>, PacketError> {
        if self.payload.len() > MAX_PAYLOAD { return Err(PacketError::PayloadTooLarge); }
        let mut b = Vec::with_capacity(HEADER_LEN + self.payload.len());
        b.extend_from_slice(&MAGIC);
        b.push(VERSION);
        b.push(self.ptype);
        b.push(self.priority);
        b.push(self.hop_limit);
        b.extend_from_slice(&self.packet_id);
        b.extend_from_slice(&self.dest);
        b.extend_from_slice(&self.expiry.to_be_bytes());
        b.extend_from_slice(&(self.payload.len() as u16).to_be_bytes());
        b.extend_from_slice(&self.payload);
        Ok(b)
    }

    pub fn decode(b: &[u8]) -> Result<Packet, PacketError> {
        if b.len() < HEADER_LEN { return Err(PacketError::TooShort); }
        if b[0..2] != MAGIC { return Err(PacketError::BadMagic); }
        if b[2] != VERSION { return Err(PacketError::BadVersion); }
        let len = u16::from_be_bytes([b[38], b[39]]) as usize;
        if len > MAX_PAYLOAD { return Err(PacketError::PayloadTooLarge); }
        if b.len() != HEADER_LEN + len { return Err(PacketError::BadLength); }
        let mut packet_id = [0u8; 16]; packet_id.copy_from_slice(&b[6..22]);
        let mut dest = [0u8; 8]; dest.copy_from_slice(&b[22..30]);
        let mut e = [0u8; 8]; e.copy_from_slice(&b[30..38]);
        Ok(Packet {
            ptype: b[3], priority: b[4], hop_limit: b[5], packet_id, dest,
            expiry: u64::from_be_bytes(e), payload: b[HEADER_LEN..].to_vec(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> Packet {
        Packet { ptype: 1, priority: 0, hop_limit: 8, packet_id: [7; 16], dest: [9; 8], expiry: 1000, payload: vec![1, 2, 3] }
    }
    #[test] fn roundtrip() { let p = sample(); assert_eq!(Packet::decode(&p.encode().unwrap()).unwrap(), p); }
    #[test] fn rejects_short() { assert_eq!(Packet::decode(&[0; 5]), Err(PacketError::TooShort)); }
    #[test] fn rejects_bad_magic() { let mut b = sample().encode().unwrap(); b[0] = 0; assert_eq!(Packet::decode(&b), Err(PacketError::BadMagic)); }
    #[test] fn rejects_bad_length() { let mut b = sample().encode().unwrap(); b.push(0); assert_eq!(Packet::decode(&b), Err(PacketError::BadLength)); }
}
