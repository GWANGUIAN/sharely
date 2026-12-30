//! Answers `data` requests over stdin and stdout, for the contract tests of the page. Each request
//! and answer is `[length: u32 LE][frame]`. Ends with the input.

use std::io::{self, Read, Write};
use std::path::PathBuf;

use sharely::data::Data;

fn main() -> io::Result<()> {
    let folders: Vec<_> = std::env::args_os().skip(1).map(PathBuf::from).collect();
    let [data, downloads] = folders.as_slice() else {
        return Err(io::Error::other(
            "usage: bridge <data folder> <downloads folder>",
        ));
    };
    let data = Data::open(data, downloads.clone())
        .map_err(|error| io::Error::other(format!("{error:?}")))?;
    let (mut input, mut output) = (io::stdin().lock(), io::stdout().lock());
    let mut length = [0; 4];
    while input.read_exact(&mut length).is_ok() {
        let mut request = vec![0; u32::from_le_bytes(length) as usize];
        input.read_exact(&mut request)?;
        let answer = data.answer(&request).encode();
        output.write_all(&(answer.len() as u32).to_le_bytes())?;
        output.write_all(&answer)?;
        output.flush()?;
    }
    Ok(())
}
