//! Reads the title of a web page, without telling the page who asks and without reaching anything
//! in the local network.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, ToSocketAddrs};
use std::time::Duration;

use encoding_rs::{Encoding, UTF_8};
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::header::{ACCEPT, CONTENT_TYPE, LOCATION};
use reqwest::{Client, redirect::Policy};
use url::{Host, Url};

const TIME_LIMIT: Duration = Duration::from_secs(5);
const MAX_REDIRECTS: usize = 5;
/// Titles are at the start. Some pages put a lot of scripts before them.
const MAX_BYTES: usize = 256 * 1024;
const MAX_TITLE: usize = 300;

pub async fn title_of(address: &str) -> Option<String> {
    let mut url = Url::parse(address).ok()?;
    let client = Client::builder()
        .dns_resolver(PublicOnly)
        .no_proxy()
        .redirect(Policy::none())
        .referer(false)
        .timeout(TIME_LIMIT)
        .user_agent("Mozilla/5.0 (compatible; Sharely link title)")
        .build()
        .ok()?;
    for _ in 0..=MAX_REDIRECTS {
        if !may_open(&url) {
            return None;
        }
        let request = client.get(url.clone()).header(ACCEPT, "text/html");
        let mut response = request.send().await.ok()?;
        let header = |name| response.headers().get(name)?.to_str().ok();
        if response.status().is_redirection() {
            url = url.join(header(LOCATION)?).ok()?;
            continue;
        }
        let content_type = header(CONTENT_TYPE)?.to_ascii_lowercase();
        if !response.status().is_success() || !content_type.contains("html") {
            return None;
        }
        let mut page = Vec::new();
        while let Some(chunk) = response.chunk().await.ok()? {
            page.extend_from_slice(&chunk);
            if page.len() >= MAX_BYTES || find(&page, b"</title").is_some() {
                break;
            }
        }
        return title_in(&page, &content_type);
    }
    None
}

/// The resolver never sees an address that is written as numbers, so that is checked here.
fn may_open(url: &Url) -> bool {
    let is_web = matches!(url.scheme(), "http" | "https");
    let has_name = !url.username().is_empty() || url.password().is_some();
    let is_public = match url.host() {
        Some(Host::Domain(_)) => true,
        Some(Host::Ipv4(address)) => is_public(address.into()),
        Some(Host::Ipv6(address)) => is_public(address.into()),
        None => false,
    };
    is_web && !has_name && is_public
}

/// Looks names up, and refuses those that lead into the local network. The connection goes to the
/// addresses that were checked, so a second answer cannot be another one.
struct PublicOnly;

impl Resolve for PublicOnly {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let look_up = move || (name.as_str(), 0).to_socket_addrs().map(Vec::from_iter);
            let found = tauri::async_runtime::spawn_blocking(look_up).await??;
            if found.iter().any(|address| !is_public(address.ip())) {
                return Err("not a public address".into());
            }
            Ok(Box::new(found.into_iter()) as Addrs)
        })
    }
}

fn is_public(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => is_public_v4(address),
        IpAddr::V6(address) => is_public_v6(address),
    }
}

/// https://www.iana.org/assignments/iana-ipv4-special-registry
fn is_public_v4(address: Ipv4Addr) -> bool {
    let [a, b, c, _] = address.octets();
    let is_special = address.is_private()
        || address.is_loopback()
        || address.is_link_local()
        || address.is_documentation()
        || a == 0
        || a >= 224
        || (a == 100 && b & 0xC0 == 64)
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 88 && c == 99)
        || (a == 198 && b & 0xFE == 18);
    !is_special
}

/// Only 2000::/3 is in use on the internet. Parts of it carry an IPv4 address inside.
fn is_public_v6(address: Ipv6Addr) -> bool {
    let parts = address.segments();
    let is_global = parts[0] & 0xE000 == 0x2000;
    let is_special = parts[0] == 0x2002 // 6to4
        || (parts[0] == 0x2001 && parts[1] < 0x0200) // Teredo and other protocols
        || (parts[0] == 0x2001 && parts[1] == 0x0DB8)
        || (parts[0] == 0x3FFF && parts[1] < 0x1000);
    is_global && !is_special
}

fn title_in(page: &[u8], content_type: &str) -> Option<String> {
    let start = find(page, b"<title")?;
    let rest = &page[start..];
    let rest = &rest[rest.iter().position(|&byte| byte == b'>')? + 1..];
    let title = &rest[..find(rest, b"</title")?];
    let (text, _, _) = charset_of(page, content_type).decode(title);
    let text = html_escape::decode_html_entities(&text);
    Some(tidy(&text)).filter(|title| !title.is_empty())
}

/// In the order that browsers use: a mark at the start, the header, then the page itself.
fn charset_of(page: &[u8], content_type: &str) -> &'static Encoding {
    let named = |text: &str| {
        let (_, after) = text.split_once("charset")?;
        let after = after.trim_start().strip_prefix('=')?.trim_start();
        let after = after.trim_start_matches(['"', '\'']);
        let end = after
            .find(|each: char| !each.is_ascii_alphanumeric() && !"-_:".contains(each))
            .unwrap_or(after.len());
        Encoding::for_label(&after.as_bytes()[..end])
    };
    if let Some((encoding, _)) = Encoding::for_bom(page) {
        return encoding;
    }
    let start = String::from_utf8_lossy(&page[..page.len().min(4096)]).to_ascii_lowercase();
    named(content_type)
        .or_else(|| named(&start))
        .unwrap_or(UTF_8)
}

fn tidy(text: &str) -> String {
    let is_hidden = |each: char| {
        each.is_control()
            || matches!(each, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' | '\u{FEFF}')
    };
    let words: Vec<String> = text
        .split_whitespace()
        .map(|word| word.chars().filter(|&each| !is_hidden(each)).collect())
        .filter(|word: &String| !word.is_empty())
        .collect();
    words.join(" ").chars().take(MAX_TITLE).collect()
}

/// Ignores upper and lower case. `wanted` is in lower case.
fn find(bytes: &[u8], wanted: &[u8]) -> Option<usize> {
    bytes
        .windows(wanted.len())
        .position(|part| part.eq_ignore_ascii_case(wanted))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_addresses_are_refused_in_every_form() {
        let refused = [
            "http://127.0.0.1/",
            "http://2130706433/",
            "http://0x7f.1/",
            "http://10.0.0.1/",
            "http://172.16.0.1/",
            "http://192.168.0.1/",
            "http://169.254.169.254/latest",
            "http://100.64.0.1/",
            "http://0.0.0.0/",
            "http://224.0.0.1/",
            "http://[::1]/",
            "http://[fe80::1]/",
            "http://[fd00::1]/",
            "http://[::ffff:127.0.0.1]/",
            "http://[2002:7f00:1::]/",
            "http://[64:ff9b::7f00:1]/",
            "ftp://example.com/",
            "file:///C:/",
            "https://name:password@example.com/",
        ];
        for address in refused {
            let url = Url::parse(address).expect("an address");
            assert!(!may_open(&url), "{address}");
        }
        for address in [
            "https://example.com/",
            "http://1.1.1.1/",
            "http://[2606:4700::1111]/",
        ] {
            assert!(
                may_open(&Url::parse(address).expect("an address")),
                "{address}"
            );
        }
    }

    #[test]
    fn a_name_that_leads_home_is_refused() {
        let found = tauri::async_runtime::block_on(
            PublicOnly.resolve("localhost".parse().expect("a name")),
        );
        assert!(found.is_err());
    }

    #[test]
    fn titles_are_decoded_and_tidied() {
        let html = "text/html";
        let title = |page: &str| title_in(page.as_bytes(), html);
        let expected = Some("A & B – it's".to_owned());
        assert_eq!(
            title("<head><TITLE lang=en>\n A &amp; B\t&ndash; it&#39;s </Title>"),
            expected
        );
        assert_eq!(title("<title> </title>"), None);
        assert_eq!(title("<title>cut off"), None);
        assert_eq!(title("<p>none"), None);
        assert_eq!(title("<title>a\u{202E}b</title>"), Some("ab".to_owned()));
        let long = format!("<title>{}</title>", "가".repeat(1000));
        assert_eq!(title(&long).map(|title| title.chars().count()), Some(300));
    }

    #[test]
    fn older_korean_pages_can_be_read() {
        let (title, encoding, _) = encoding_rs::EUC_KR.encode("한국어 제목");
        assert_eq!(encoding.name(), "EUC-KR");
        let page = [b"<meta charset='euc-kr'><title>", &*title, b"</title>"].concat();
        assert_eq!(title_in(&page, "text/html"), Some("한국어 제목".to_owned()));
        let page = [b"<title>", &*title, b"</title>"].concat();
        let content_type = "text/html; charset=euc-kr";
        assert_eq!(
            title_in(&page, content_type),
            Some("한국어 제목".to_owned())
        );
    }
}
