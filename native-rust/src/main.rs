#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

#[cfg(feature = "native")]
fn main() { if let Err(error) = epikblox_native::display::run() { eprintln!("EpikBlox: {error:#}"); std::process::exit(1); } }

#[cfg(not(feature = "native"))]
fn main() { eprintln!("Build with the native feature to run the client."); }
