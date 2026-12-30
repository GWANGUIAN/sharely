//! Checks the installed app from the outside. Each system has a tool of its own, because this is
//! about what other programs do there.

#[cfg(target_os = "macos")]
#[path = "macos/mod.rs"]
mod tool;
#[cfg(windows)]
#[path = "windows/mod.rs"]
mod tool;

fn main() {
    tool::main();
}
