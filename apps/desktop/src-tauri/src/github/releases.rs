//! Read-only access to releases. The serialized types are provider neutral so other forges can
//! return the same shapes from the same commands.

use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::actions::{api_url, get_following_redirects};
use super::api::{send_checked, GhClient};

const PAGE_SIZE: usize = 30;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Release {
    pub id: String,
    pub name: String,
    pub tag: String,
    pub body: Option<String>,
    pub author_login: Option<String>,
    pub author_avatar_url: Option<String>,
    pub created_at: String,
    pub published_at: Option<String>,
    pub draft: bool,
    pub prerelease: bool,
    pub latest: bool,
    pub url: String,
    /// Branch or commit the release was created from.
    pub target: String,
    pub assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseAsset {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub download_count: Option<u64>,
    pub url: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReleasePage {
    pub releases: Vec<Release>,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReleaseCommit {
    pub sha: String,
    pub summary: String,
}

#[derive(Deserialize)]
struct RawUser {
    login: String,
    avatar_url: String,
}

#[derive(Deserialize)]
struct RawAsset {
    id: u64,
    name: String,
    size: u64,
    download_count: u64,
    browser_download_url: String,
}

#[derive(Deserialize)]
struct RawRelease {
    id: u64,
    name: Option<String>,
    tag_name: String,
    body: Option<String>,
    author: Option<RawUser>,
    created_at: String,
    published_at: Option<String>,
    draft: bool,
    prerelease: bool,
    html_url: String,
    target_commitish: String,
    #[serde(default)]
    assets: Vec<RawAsset>,
}

impl RawRelease {
    fn into_release(self, latest_id: Option<u64>) -> Release {
        let (author_login, author_avatar_url) =
            self.author.map(|a| (a.login, a.avatar_url)).unzip();
        Release {
            latest: latest_id == Some(self.id),
            id: self.id.to_string(),
            // A release without a title is shown under its tag, like on GitHub.
            name: self
                .name
                .filter(|n| !n.trim().is_empty())
                .unwrap_or_else(|| self.tag_name.clone()),
            tag: self.tag_name,
            body: self.body,
            author_login,
            author_avatar_url,
            created_at: self.created_at,
            published_at: self.published_at,
            draft: self.draft,
            prerelease: self.prerelease,
            url: self.html_url,
            target: self.target_commitish,
            assets: self
                .assets
                .into_iter()
                .map(|a| ReleaseAsset {
                    id: a.id.to_string(),
                    name: a.name,
                    size: a.size,
                    download_count: Some(a.download_count),
                    url: a.browser_download_url,
                })
                .collect(),
        }
    }
}

/// The release GitHub marks as "Latest". A repository without a published full release has
/// none (404), and a failure here only costs the badge, never the list.
async fn latest_release_id(gh: &GhClient, owner: &str, repo: &str) -> Option<u64> {
    #[derive(Deserialize)]
    struct Id {
        id: u64,
    }
    let path = format!("/repos/{owner}/{repo}/releases/latest");
    let res = send_checked(gh.get(&path)).await.ok()?;
    res.json::<Id>().await.ok().map(|r| r.id)
}

pub async fn list_releases(
    host: &str,
    token: &str,
    owner: &str,
    repo: &str,
    page: u32,
) -> Result<ReleasePage, String> {
    let gh = GhClient::new(host, token)?;
    let path = format!("/repos/{owner}/{repo}/releases?per_page={PAGE_SIZE}&page={page}");
    let res = send_checked(gh.get(&path)).await?;
    let raw: Vec<RawRelease> = res.json().await.map_err(|e| e.to_string())?;
    let latest = latest_release_id(&gh, owner, repo).await;
    Ok(ReleasePage {
        has_more: raw.len() == PAGE_SIZE,
        releases: raw.into_iter().map(|r| r.into_release(latest)).collect(),
    })
}

/// Percent-encodes a git ref for use in a URL path, keeping `/` as GitHub expects.
fn encode_ref(name: &str) -> String {
    name.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-_./".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

/// The commit a release's tag points at.
pub async fn get_release_commit(
    host: &str,
    token: &str,
    owner: &str,
    repo: &str,
    reference: &str,
) -> Result<ReleaseCommit, String> {
    #[derive(Deserialize)]
    struct RawCommitMessage {
        message: String,
    }
    #[derive(Deserialize)]
    struct RawCommit {
        sha: String,
        commit: RawCommitMessage,
    }
    let gh = GhClient::new(host, token)?;
    let path = format!("/repos/{owner}/{repo}/commits/{}", encode_ref(reference));
    let res = send_checked(gh.get(&path)).await?;
    let raw: RawCommit = res.json().await.map_err(|e| e.to_string())?;
    Ok(ReleaseCommit {
        summary: raw.commit.message.lines().next().unwrap_or("").to_string(),
        sha: raw.sha,
    })
}

/// Writes the body next to `dest` first and renames it into place, so a failed download never
/// leaves a truncated file behind (or destroys the one being replaced).
async fn save_body(mut res: reqwest::Response, dest: &Path) -> Result<(), String> {
    let mut name = dest
        .file_name()
        .ok_or("invalid destination")?
        .to_os_string();
    name.push(".gitbud-part");
    let part: PathBuf = dest.with_file_name(name);
    let result = async {
        let mut file = std::fs::File::create(&part).map_err(|e| e.to_string())?;
        while let Some(chunk) = res
            .chunk()
            .await
            .map_err(|e| format!("Download failed: {}", e.without_url()))?
        {
            file.write_all(&chunk).map_err(|e| e.to_string())?;
        }
        drop(file);
        std::fs::rename(&part, dest).map_err(|e| e.to_string())
    }
    .await;
    if result.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    result
}

/// Blocks on file writes, run it on the blocking pool.
pub async fn download_asset(
    host: &str,
    token: &str,
    owner: &str,
    repo: &str,
    asset_id: &str,
    dest: &Path,
) -> Result<(), String> {
    let asset_id: u64 = asset_id.parse().map_err(|_| "invalid asset id")?;
    let gh = GhClient::new(host, token)?;
    let url = api_url(
        &gh,
        &format!("/repos/{owner}/{repo}/releases/assets/{asset_id}"),
    )?;
    let res = get_following_redirects(url, token, "application/octet-stream").await?;
    save_body(res, dest).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::github::actions::tests::{ok, serve};

    fn raw(id: u64, name: Option<&str>) -> RawRelease {
        serde_json::from_value(serde_json::json!({
            "id": id, "name": name, "tag_name": "v1.0.0", "body": "notes", "author": null,
            "created_at": "c", "published_at": null, "draft": true, "prerelease": false,
            "html_url": "u", "target_commitish": "main",
            "assets": [{"id": 9, "name": "a.zip", "size": 3, "download_count": 4,
                        "browser_download_url": "d"}],
        }))
        .unwrap()
    }

    #[test]
    fn maps_name_fallback_latest_and_assets() {
        let release = raw(5, Some(" ")).into_release(Some(5));
        assert_eq!(release.name, "v1.0.0");
        assert!(release.latest);
        assert_eq!(release.assets[0].download_count, Some(4));
        assert!(!raw(6, Some("x")).into_release(Some(5)).latest);
    }

    #[test]
    fn encodes_refs_but_keeps_slashes() {
        assert_eq!(encode_ref("release/v1+2#3"), "release/v1%2B2%233");
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "gitbud-test-releases-{name}-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn get(base: &str) -> reqwest::Response {
        let url = reqwest::Url::parse(base).unwrap();
        tauri::async_runtime::block_on(get_following_redirects(url, "t", "*/*")).unwrap()
    }

    #[test]
    fn saves_the_asset() {
        let dir = temp_dir("save");
        let dest = dir.join("a.bin");
        let (base, _) = serve(vec![ok("abc")]);

        tauri::async_runtime::block_on(save_body(get(&base), &dest)).unwrap();

        assert_eq!(std::fs::read(&dest).unwrap(), b"abc");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_download_keeps_the_existing_file() {
        let dir = temp_dir("fail");
        let dest = dir.join("a.bin");
        std::fs::write(&dest, "old").unwrap();
        // Promises more bytes than it sends.
        let (base, _) = serve(vec![
            "HTTP/1.1 200 OK\r\nContent-Length: 10\r\nConnection: close\r\n\r\nabc".to_string(),
        ]);

        let result = tauri::async_runtime::block_on(save_body(get(&base), &dest));

        assert!(result.is_err());
        assert_eq!(std::fs::read(&dest).unwrap(), b"old");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
