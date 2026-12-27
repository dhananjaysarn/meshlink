//! Relay decision logic: drop malformed/expired/duplicate/hop-exhausted, else forward.
use crate::packet::{Packet, PacketError};
use std::collections::{HashSet, VecDeque};

#[derive(Debug, PartialEq)]
pub enum DropReason { Malformed(PacketError), Expired, Duplicate, HopLimit, RelayDisabled }

#[derive(Debug, PartialEq)]
pub enum Decision { Deliver(Packet), Forward(Packet), Drop(DropReason) }

pub struct Router {
    pub my_dest: [u8; 8],
    pub relay_enabled: bool,
    seen: HashSet<[u8; 16]>,
    order: VecDeque<[u8; 16]>,
    cap: usize,
}

impl Router {
    pub fn new(my_dest: [u8; 8], relay_enabled: bool, cap: usize) -> Self {
        Router { my_dest, relay_enabled, seen: HashSet::new(), order: VecDeque::new(), cap }
    }

    pub fn handle(&mut self, raw: &[u8], now: u64) -> Decision {
        let mut p = match Packet::decode(raw) {
            Ok(p) => p,
            Err(e) => return Decision::Drop(DropReason::Malformed(e)),
        };
        if p.expiry <= now { return Decision::Drop(DropReason::Expired); }
        if self.seen.contains(&p.packet_id) { return Decision::Drop(DropReason::Duplicate); }
        self.remember(p.packet_id);
        if p.dest == self.my_dest { return Decision::Deliver(p); }
        if !self.relay_enabled { return Decision::Drop(DropReason::RelayDisabled); }
        if p.hop_limit == 0 { return Decision::Drop(DropReason::HopLimit); }
        p.hop_limit -= 1;
        Decision::Forward(p)
    }

    fn remember(&mut self, id: [u8; 16]) {
        if self.order.len() >= self.cap {
            if let Some(old) = self.order.pop_front() { self.seen.remove(&old); }
        }
        self.seen.insert(id);
        self.order.push_back(id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn pkt(dest: [u8; 8], hops: u8, exp: u64, id: u8) -> Vec<u8> {
        Packet { ptype: 1, priority: 0, hop_limit: hops, packet_id: [id; 16], dest, expiry: exp, payload: vec![0xAA] }.encode().unwrap()
    }
    #[test] fn delivers_to_self() {
        let mut r = Router::new([1; 8], false, 16);
        assert!(matches!(r.handle(&pkt([1; 8], 3, 100, 1), 10), Decision::Deliver(_)));
    }
    #[test] fn forwards_and_decrements() {
        let mut r = Router::new([1; 8], true, 16);
        match r.handle(&pkt([2; 8], 3, 100, 1), 10) { Decision::Forward(p) => assert_eq!(p.hop_limit, 2), d => panic!("{:?}", d) }
    }
    #[test] fn drops_duplicate() {
        let mut r = Router::new([1; 8], true, 16);
        let b = pkt([2; 8], 3, 100, 1);
        r.handle(&b, 10);
        assert_eq!(r.handle(&b, 10), Decision::Drop(DropReason::Duplicate));
    }
    #[test] fn drops_expired() {
        let mut r = Router::new([1; 8], true, 16);
        assert_eq!(r.handle(&pkt([2; 8], 3, 5, 1), 10), Decision::Drop(DropReason::Expired));
    }
    #[test] fn drops_hop_exhausted() {
        let mut r = Router::new([1; 8], true, 16);
        assert_eq!(r.handle(&pkt([2; 8], 0, 100, 1), 10), Decision::Drop(DropReason::HopLimit));
    }
    #[test] fn relay_disabled() {
        let mut r = Router::new([1; 8], false, 16);
        assert_eq!(r.handle(&pkt([2; 8], 3, 100, 1), 10), Decision::Drop(DropReason::RelayDisabled));
    }
}
