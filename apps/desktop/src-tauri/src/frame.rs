//! What travels between the page and Rust: a JSON part with the raw bytes behind it, so that a
//! chunk of a file does not have to become text on the way.
//!
//! `[length of the head: u32 LE][head: JSON {"blobs": [length, ...], "body": ...}][blob]...`

use serde::{Deserialize, Serialize, de::DeserializeOwned};

#[derive(Serialize, Deserialize)]
struct Head<Body> {
    blobs: Vec<usize>,
    body: Body,
}

pub fn decode<Body: DeserializeOwned>(bytes: &[u8]) -> Option<(Body, Vec<&[u8]>)> {
    let (length, rest) = bytes.split_first_chunk::<4>()?;
    let (head, mut rest) = rest.split_at_checked(u32::from_le_bytes(*length) as usize)?;
    let head: Head<Body> = serde_json::from_slice(head).ok()?;
    let mut blobs = Vec::with_capacity(head.blobs.len());
    for length in head.blobs {
        let (blob, after) = rest.split_at_checked(length)?;
        blobs.push(blob);
        rest = after;
    }
    rest.is_empty().then_some((head.body, blobs))
}

pub fn encode<Body: Serialize>(body: &Body, blobs: &[Vec<u8>]) -> Vec<u8> {
    let lengths = blobs.iter().map(Vec::len).collect();
    let head = Head {
        blobs: lengths,
        body,
    };
    let head = serde_json::to_vec(&head).expect("answers are plain data");
    let mut bytes = (head.len() as u32).to_le_bytes().to_vec();
    bytes.extend(head);
    for blob in blobs {
        bytes.extend(blob);
    }
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bytes_survive_a_round_trip() {
        let blobs = vec![vec![0, 255], vec![], vec![7; 3]];
        let bytes = encode(&"한글", &blobs);
        let (body, read) = decode::<String>(&bytes).expect("a whole frame");
        assert_eq!(body, "한글");
        assert_eq!(read, blobs);
    }

    #[test]
    fn a_broken_frame_is_refused() {
        let whole = encode(&1, &[vec![1, 2, 3]]);
        for cut in 0..whole.len() {
            assert!(decode::<i32>(&whole[..cut]).is_none(), "cut at {cut}");
        }
        let longer = [whole.as_slice(), &[0]].concat();
        assert!(decode::<i32>(&longer).is_none());
        assert!(decode::<String>(&whole).is_none());
        assert!(decode::<i32>(&[255; 8]).is_none());
    }
}
