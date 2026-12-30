// Window handles are raw pointers, but Windows checks them, so passing a stale one is harmless.
#![allow(clippy::not_unsafe_ptr_arg_deref)]

pub mod clipboard;
pub mod engine;
pub mod keys;
pub mod process;
pub mod snap;
