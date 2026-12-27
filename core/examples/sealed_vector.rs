//! Prints a sealed payload (hex) for the fixed interop identities; sim/test_interop.py opens it with the Python implementation.
use meshlink_core::{identity::Identity, sealed};
use x25519_dalek::{PublicKey, StaticSecret};
fn main() {
    let a = Identity::from_seeds([1; 32], [2; 32]);
    let c = Identity::from_seeds([3; 32], [4; 32]);
    let cpub = *PublicKey::from(&StaticSecret::from([4u8; 32])).as_bytes();
    let pid: [u8; 16] = core::array::from_fn(|i| i as u8); let dest: [u8; 8] = core::array::from_fn(|i| i as u8);
    let _ = &c;
    let p = sealed::seal(&a, &cpub, b"hello from rust", 1, &pid, &dest, 2_000_000_000);
    println!("{}", p.iter().map(|b| format!("{:02x}", b)).collect::<String>());
}
