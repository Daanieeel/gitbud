//! Lossless text decoding: whatever was read can be written back byte for byte.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Encoding {
    Utf8,
    Utf8Bom,
    Utf16Le,
    Utf16Be,
    /// Fallback for bytes that are not valid UTF-8: every byte maps to one character and back.
    Latin1,
}

const UTF8_BOM: &[u8] = &[0xEF, 0xBB, 0xBF];
const UTF16_LE_BOM: &[u8] = &[0xFF, 0xFE];
const UTF16_BE_BOM: &[u8] = &[0xFE, 0xFF];
const BINARY_SNIFF_BYTES: usize = 8000;

fn decode_utf16(bytes: &[u8], read: fn([u8; 2]) -> u16) -> Option<String> {
    let pairs = bytes.chunks_exact(2);
    if !pairs.remainder().is_empty() {
        return None;
    }
    let units: Vec<u16> = pairs.map(|pair| read([pair[0], pair[1]])).collect();
    String::from_utf16(&units).ok()
}

/// Returns `None` for binary content.
pub fn decode(bytes: &[u8]) -> Option<(String, Encoding)> {
    if let Some(rest) = bytes.strip_prefix(UTF16_LE_BOM) {
        return decode_utf16(rest, u16::from_le_bytes).map(|s| (s, Encoding::Utf16Le));
    }
    if let Some(rest) = bytes.strip_prefix(UTF16_BE_BOM) {
        return decode_utf16(rest, u16::from_be_bytes).map(|s| (s, Encoding::Utf16Be));
    }
    if bytes.iter().take(BINARY_SNIFF_BYTES).any(|&b| b == 0) {
        return None;
    }
    let (body, encoding) = match bytes.strip_prefix(UTF8_BOM) {
        Some(rest) => (rest, Encoding::Utf8Bom),
        None => (bytes, Encoding::Utf8),
    };
    match std::str::from_utf8(body) {
        Ok(text) => Some((text.to_string(), encoding)),
        Err(_) => Some((
            bytes.iter().map(|&b| char::from(b)).collect(),
            Encoding::Latin1,
        )),
    }
}

pub fn encode(text: &str, encoding: Encoding) -> Result<Vec<u8>, String> {
    let with_bom = |bom: &[u8], body: Vec<u8>| [bom, &body].concat();
    Ok(match encoding {
        Encoding::Utf8 => text.as_bytes().to_vec(),
        Encoding::Utf8Bom => with_bom(UTF8_BOM, text.as_bytes().to_vec()),
        Encoding::Utf16Le => with_bom(
            UTF16_LE_BOM,
            text.encode_utf16().flat_map(u16::to_le_bytes).collect(),
        ),
        Encoding::Utf16Be => with_bom(
            UTF16_BE_BOM,
            text.encode_utf16().flat_map(u16::to_be_bytes).collect(),
        ),
        Encoding::Latin1 => text
            .chars()
            .map(|c| {
                u8::try_from(u32::from(c)).map_err(|_| {
                    format!("This file is not UTF-8 and can't store the character \"{c}\"")
                })
            })
            .collect::<Result<_, _>>()?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_every_supported_encoding() {
        let samples: [&[u8]; 5] = [
            b"a\r\nb\n",
            b"\xEF\xBB\xBFa\n",
            b"\xFF\xFEa\x00\n\x00",
            b"\xFE\xFF\x00a\x00\n",
            b"caf\xE9\r\n",
        ];
        for bytes in samples {
            let (text, encoding) = decode(bytes).unwrap();
            assert_eq!(encode(&text, encoding).unwrap(), bytes);
        }
    }

    #[test]
    fn nul_bytes_mean_binary() {
        assert!(decode(b"PNG\x00\x01").is_none());
    }

    #[test]
    fn latin1_refuses_characters_it_cannot_store() {
        assert!(encode("\u{20AC}", Encoding::Latin1).is_err());
    }
}
