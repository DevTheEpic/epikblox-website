use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use url::Url;

pub const SITE: &str = "https://epikblox-website.justusguy421.workers.dev";
/// Account and database requests use Render directly; SITE remains the public link origin.
pub const ACCOUNT_SERVICE: &str = "https://epikblox-website.onrender.com";
pub const AGENT: &str = concat!(
    "EpikbloxApp/Desktop/1.290.11430 EpikbloxNativeRust/",
    env!("CARGO_PKG_VERSION")
);
pub const VERSION: u32 = 13;
pub const BUILT_INS: [&str; 8] = [
    "crossroads",
    "doomspire",
    "fencing",
    "midnight-sword-fight",
    "speeding-wall",
    "moon-falling",
    "terrian-test",
    "teapots-of-doom",
];

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Launch {
    Play {
        game: String,
        server: Option<String>,
    },
    Build {
        game: Option<String>,
    },
}

fn numeric(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 15
        && !value.starts_with('0')
        && value.bytes().all(|n| n.is_ascii_digit())
}
pub fn uuid(value: &str) -> bool {
    value.len() == 36 && uuid::Uuid::parse_str(value).is_ok()
}
pub fn game_id(value: &str) -> bool {
    BUILT_INS.contains(&value)
        || value.strip_prefix("preview:").is_some_and(uuid)
        || value.strip_prefix("community:").is_some_and(|v| {
            let parts: Vec<_> = v.split(':').collect();
            (parts.len() == 1 || parts.len() == 2) && parts.iter().all(|v| numeric(v))
        })
}
pub fn canonical_game_id(value: &str) -> Option<String> {
    if game_id(value) {
        return Some(value.into());
    }
    if value == "test" {
        return Some("crossroads".into());
    }
    let place = value.strip_prefix("community-").unwrap_or(value);
    numeric(place).then(|| format!("community:{place}"))
}

pub fn parse_launch(text: &str) -> Result<Launch> {
    ensure!(
        text.len() <= 512 && !text.chars().any(|c| c.is_control() || c == '\\'),
        "Invalid game address."
    );
    let url = Url::parse(text)?;
    ensure!(
        url.username().is_empty() && url.password().is_none() && url.fragment().is_none(),
        "Invalid game address."
    );
    let mut seen = HashSet::new();
    let mut args = BTreeMap::new();
    for (key, value) in url.query_pairs() {
        ensure!(seen.insert(key.to_string()), "Repeated game option.");
        args.insert(key.to_string(), value.to_string());
    }
    let (build, mut game) = if url.scheme() == "epikblox" {
        ensure!(
            url.path().is_empty() || url.path() == "/",
            "Invalid game address."
        );
        match url.host_str() {
            Some("play") => (false, args.remove("game")),
            Some("build") => (true, args.remove("game")),
            _ => bail!("Invalid game address."),
        }
    } else {
        ensure!(
            url.origin().ascii_serialization() == SITE,
            "Untrusted game address."
        );
        let path = url
            .path()
            .strip_prefix("/new")
            .unwrap_or(url.path())
            .trim_end_matches('/');
        if path == "/build" {
            (true, args.remove("game"))
        } else if let Some(id) = path.strip_prefix("/play/community/") {
            let mut parts = id.split('/');
            let id = parts.next().unwrap_or("");
            let slug = parts.next();
            ensure!(
                numeric(id)
                    && slug.is_none_or(|s| !s.is_empty() && s.len() <= 128)
                    && parts.next().is_none(),
                "Invalid community game."
            );
            (false, Some(format!("community:{id}")))
        } else if let Some(id) = path.strip_prefix("/play/") {
            (false, Some(id.to_owned()))
        } else {
            bail!("Invalid game address.")
        }
    };
    if build {
        ensure!(
            args.is_empty() && game.as_deref().is_none_or(uuid),
            "Invalid Build address."
        );
        return Ok(Launch::Build { game });
    }
    let server = args.remove("serverId");
    ensure!(
        args.is_empty() && server.as_deref().is_none_or(uuid),
        "Invalid server address."
    );
    if game.as_deref() == Some("test") {
        game = Some("crossroads".into());
    }
    let game = game.ok_or_else(|| anyhow::anyhow!("Missing game."))?;
    ensure!(game_id(&game), "Unknown game.");
    Ok(Launch::Play { game, server })
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Player {
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub p: [f32; 3],
    #[serde(default = "identity")]
    pub q: [f32; 4],
    #[serde(default)]
    pub v: [f32; 3],
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub ack: u64,
    #[serde(default, rename = "ackPosition")]
    pub ack_position: Option<[f32; 3]>,
    #[serde(default)]
    pub grounded: bool,
    #[serde(default)]
    pub dead: bool,
    #[serde(default)]
    pub fly: bool,
    #[serde(default)]
    pub health: f32,
    #[serde(default, rename = "maxHealth")]
    pub max_health: f32,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub speed: f32,
    #[serde(default)]
    pub equipped: u32,
    #[serde(default)]
    pub colors: BTreeMap<String, String>,
    #[serde(default)]
    pub l: [f32; 2],
    #[serde(default, rename = "inWater")]
    pub in_water: bool,
    #[serde(default)]
    pub swimming: bool,
    #[serde(default, rename = "accountPaused")]
    pub account_paused: bool,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}
fn identity() -> [f32; 4] {
    [0.0, 0.0, 0.0, 1.0]
}
impl Player {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            !self.id.is_empty() && self.id.len() <= 128 && self.name.len() <= 128,
            "Invalid player identity."
        );
        ensure!(
            self.p
                .into_iter()
                .chain(self.q)
                .chain(self.v)
                .all(f32::is_finite)
                && glam::Quat::from_array(self.q).length_squared() > 1e-8,
            "Invalid player pose."
        );
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recent_games_resolve_without_waiting_for_the_catalog() {
        for (input, expected) in [
            ("community-1001", "community:1001"),
            ("1001", "community:1001"),
            ("community:1001:7", "community:1001:7"),
            ("crossroads", "crossroads"),
            ("test", "crossroads"),
        ] {
            assert_eq!(canonical_game_id(input).as_deref(), Some(expected));
        }
        for input in [
            "community-../1",
            "community-0",
            "unknown",
            "https://other.example",
        ] {
            assert_eq!(canonical_game_id(input), None);
        }
    }
    #[test]
    fn protocol_urls_keep_only_game_and_server_identity() {
        assert_eq!(
            parse_launch("epikblox://play?game=test").unwrap(),
            Launch::Play {
                game: "crossroads".into(),
                server: None
            }
        );
        assert!(
            matches!(parse_launch(&format!("{SITE}/play/community/42/")), Ok(Launch::Play {game, ..}) if game == "community:42")
        );
        let test_id = "preview:12345678-1234-4234-9234-123456789012";
        assert_eq!(parse_launch(&format!("epikblox://play?game={test_id}")).unwrap(), Launch::Play { game: test_id.into(), server: None });
        for text in [
            "epikblox://play?game=crossroads&game=fencing",
            "epikblox://play?game=../x",
            "epikblox://play?game=preview:../../etc",
            "epikblox://play?game=preview:invalid",
            "epikblox://play?game=crossroads&token=secret",
            "https://other.example/play/test/",
            "epikblox://build?game=bad",
            "epikblox://play?game=crossroads#x",
        ] {
            assert!(parse_launch(text).is_err(), "{text}");
        }
    }
}
