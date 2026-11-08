use anyhow::{Result, bail, ensure};
use glam::{Quat, Vec3};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::Arc;

fn yes() -> bool {
    true
}
fn one() -> f32 {
    1.0
}
fn unit() -> [f32; 3] {
    [1.0; 3]
}
fn rotation() -> [f32; 4] {
    [0.0, 0.0, 0.0, 1.0]
}
fn block() -> u8 {
    1
}
fn color() -> String {
    "#999999".into()
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Part {
    #[serde(default)]
    pub p: [f32; 3],
    #[serde(default = "unit")]
    pub s: [f32; 3],
    #[serde(default = "rotation")]
    pub q: [f32; 4],
    #[serde(default = "block")]
    pub shape: u8,
    #[serde(default = "yes")]
    pub solid: bool,
    #[serde(default = "yes")]
    pub anchored: bool,
    #[serde(default = "one")]
    pub alpha: f32,
    #[serde(default = "color")]
    pub color: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub group: String,
    #[serde(
        default,
        rename = "visualPosition",
        skip_serializing_if = "Option::is_none"
    )]
    pub visual_position: Option<[f32; 3]>,
    #[serde(
        default,
        rename = "visualSize",
        skip_serializing_if = "Option::is_none"
    )]
    pub visual_size: Option<[f32; 3]>,
    #[serde(
        default,
        rename = "visualShape",
        skip_serializing_if = "Option::is_none"
    )]
    pub visual_shape: Option<u8>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

impl Part {
    pub fn position(&self) -> Vec3 {
        Vec3::from(self.p)
    }
    pub fn rotation(&self) -> Quat {
        Quat::from_array(self.q).normalize()
    }
    pub fn rgba(&self) -> u32 {
        parse_color(&self.color, self.alpha)
    }
    pub fn validate(&self) -> Result<()> {
        ensure!(
            self.p
                .into_iter()
                .all(|n| n.is_finite() && n.abs() <= 100000.0),
            "Invalid part position."
        );
        ensure!(
            self.s
                .into_iter()
                .all(|n| n.is_finite() && n > 0.0 && n <= 20000.0),
            "Invalid part size."
        );
        ensure!(
            self.q.into_iter().all(f32::is_finite)
                && Quat::from_array(self.q).length_squared() > 1e-8,
            "Invalid part rotation."
        );
        ensure!(
            self.shape <= 3 && self.alpha.is_finite(),
            "Invalid part shape or opacity."
        );
        for v in [self.visual_position, self.visual_size]
            .into_iter()
            .flatten()
        {
            ensure!(
                v.into_iter().all(|n| n.is_finite() && n.abs() <= 100000.0),
                "Invalid visual part bounds."
            );
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Terrain {
    pub columns: usize,
    pub rows: usize,
    pub cell: f32,
    pub origin: [f32; 2],
    pub heights: Vec<f32>,
    #[serde(default)]
    pub materials: Vec<String>,
    #[serde(default = "terrain_bottom")]
    pub bottom: f32,
    #[serde(
        default,
        rename = "waterLevel",
        skip_serializing_if = "Option::is_none"
    )]
    pub water_level: Option<f32>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}
fn terrain_bottom() -> f32 {
    -64.0
}

impl Terrain {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            self.columns > 0 && self.rows > 0 && self.columns <= 1024 && self.rows <= 1024,
            "Invalid terrain dimensions."
        );
        ensure!(
            self.heights.len() == (self.columns + 1) * (self.rows + 1),
            "Terrain heights are incomplete."
        );
        ensure!(
            self.cell.is_finite() && self.cell > 0.0 && self.cell <= 256.0,
            "Invalid terrain spacing."
        );
        ensure!(
            self.heights
                .iter()
                .all(|n| n.is_finite() && n.abs() <= 20000.0),
            "Invalid terrain height."
        );
        ensure!(
            self.origin.into_iter().all(f32::is_finite)
                && self.bottom.is_finite()
                && self.water_level.is_none_or(f32::is_finite),
            "Invalid terrain origin or water."
        );
        Ok(())
    }
    pub fn point(&self, x: usize, z: usize) -> Vec3 {
        Vec3::new(
            self.origin[0] + x as f32 * self.cell,
            self.heights[z * (self.columns + 1) + x],
            self.origin[1] + z as f32 * self.cell,
        )
    }
    pub fn height(&self, x: f32, z: f32) -> Option<f32> {
        let u = (x - self.origin[0]) / self.cell;
        let v = (z - self.origin[1]) / self.cell;
        if u < 0.0 || v < 0.0 || u > self.columns as f32 || v > self.rows as f32 {
            return None;
        }
        let i = (u.floor() as usize).min(self.columns - 1);
        let j = (v.floor() as usize).min(self.rows - 1);
        let a = u - i as f32;
        let b = v - j as f32;
        let n = self.columns + 1;
        let k = j * n + i;
        let (h00, h10, h01, h11) = (
            self.heights[k],
            self.heights[k + 1],
            self.heights[k + n],
            self.heights[k + n + 1],
        );
        Some(if a + b <= 1.0 {
            h00 + (h10 - h00) * a + (h01 - h00) * b
        } else {
            h11 + (h01 - h11) * (1.0 - a) + (h10 - h11) * (1.0 - b)
        })
    }
    pub fn depth(&self, x: f32, z: f32) -> f32 {
        self.water_level
            .zip(self.height(x, z))
            .map(|(water, ground)| (water - ground).max(0.0))
            .unwrap_or(0.0)
    }
    pub fn triangles(&self) -> Vec<[Vec3; 3]> {
        self.triangles_in(0..self.columns, 0..self.rows)
    }

    // Each mesh remains under ep_mesh's 60,000-vertex bound even at a corner.
    #[cfg(feature = "native")]
    pub(crate) fn render_tiles(&self) -> impl Iterator<Item = Vec<[Vec3; 3]>> + '_ {
        const SIDE: usize = 64;
        (0..self.rows).step_by(SIDE).flat_map(move |z| {
            (0..self.columns).step_by(SIDE).map(move |x| {
                self.triangles_in(x..(x + SIDE).min(self.columns), z..(z + SIDE).min(self.rows))
            })
        })
    }

    fn triangles_in(
        &self,
        xs: std::ops::Range<usize>,
        zs: std::ops::Range<usize>,
    ) -> Vec<[Vec3; 3]> {
        let mut result = Vec::with_capacity(xs.len() * zs.len() * 2);
        for z in zs.clone() {
            for x in xs.clone() {
                let (a, b, c, d) = (
                    self.point(x, z),
                    self.point(x + 1, z),
                    self.point(x, z + 1),
                    self.point(x + 1, z + 1),
                );
                result.push([a, c, b]);
                result.push([b, c, d]);
            }
        }
        let mut wall = |a: Vec3, b: Vec3| {
            let c = Vec3::new(a.x, self.bottom, a.z);
            let d = Vec3::new(b.x, self.bottom, b.z);
            result.push([a, b, c]);
            result.push([b, d, c]);
        };
        for x in xs.clone() {
            if zs.start == 0 {
                wall(self.point(x, 0), self.point(x + 1, 0));
            }
            if zs.end == self.rows {
                wall(self.point(x + 1, self.rows), self.point(x, self.rows));
            }
        }
        for z in zs {
            if xs.start == 0 {
                wall(self.point(0, z + 1), self.point(0, z));
            }
            if xs.end == self.columns {
                wall(self.point(self.columns, z), self.point(self.columns, z + 1));
            }
        }
        result
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct PlaceSound {
    pub id:String, pub p:[f32;3], pub asset:String, pub volume:f32, pub radius:f32, pub enabled:bool,
    #[serde(flatten)] pub properties:BTreeMap<String, Value>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct PlaceLighting { pub hour:f32 }

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Map {
    #[serde(default, skip_serializing_if="Vec::is_empty")]
    pub sounds:Vec<PlaceSound>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub lighting:Option<PlaceLighting>,
    #[serde(default, rename = "gameId")]
    pub game_id: String,
    pub parts: Vec<Part>,
    #[serde(default)]
    pub spawns: Vec<[f32; 3]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub terrain: Option<Arc<Terrain>>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

impl Map {
    pub fn read(bytes: &[u8]) -> Result<Self> {
        ensure!(bytes.len() <= 64 * 1024 * 1024, "This map is too large.");
        let mut map: Self = serde_json::from_slice(bytes)?;
        if map.terrain.is_none() {
            if let Some(spec) = map.extra.get("terrainSpec") {
                map.terrain = Some(Arc::new(crate::terrain::generate(spec)?));
            }
        }
        map.validate()?;
        Ok(map)
    }
    pub fn validate(&self) -> Result<()> {
        ensure!(self.lighting.as_ref().is_none_or(|v|(0.0..24.0).contains(&v.hour)), "Invalid world lighting hour.");
        ensure!(self.sounds.len()<=8 && self.sounds.iter().all(|s|
            !s.id.is_empty() && s.id.len()<=64 && s.id.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'||b==b'-')
            && s.p.iter().all(|n|n.is_finite()&&n.abs()<=2048.) && (0.0..=1.0).contains(&s.volume)
            && (1.0..=512.0).contains(&s.radius) && matches!(s.asset.as_str(),"tick"|"boing"|"bass"|"impact")
        ),"Invalid world sound.");
        ensure!(self.parts.len() <= 30000, "This map has too many parts.");
        for part in &self.parts {
            part.validate()?;
        }
        if let Some(t) = &self.terrain {
            t.validate()?;
        }
        if self.extra.contains_key("terrainSpec") && self.terrain.is_none() {
            bail!("This map's generated terrain is missing.");
        }
        for spawn in &self.spawns {
            ensure!(
                spawn
                    .into_iter()
                    .all(|n| n.is_finite() && n.abs() <= 100000.0),
                "Invalid spawn."
            );
        }
        Ok(())
    }
    pub fn spawn(&self) -> Vec3 {
        self.spawns
            .first()
            .copied()
            .or_else(|| {
                self.extra
                    .get("spawn")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
            })
            .map(Vec3::from)
            .unwrap_or(Vec3::new(0.0, 20.0, 0.0))
    }
}

pub fn parse_color(text: &str, alpha: f32) -> u32 {
    let value = text.strip_prefix('#').unwrap_or(text);
    let rgb = if value.len() == 6 {
        u32::from_str_radix(value, 16).unwrap_or(0x999999)
    } else if value.len() == 3 {
        let n = u32::from_str_radix(value, 16).unwrap_or(0x999);
        ((n >> 8 & 15) * 17 << 16) | ((n >> 4 & 15) * 17 << 8) | (n & 15) * 17
    } else {
        0x999999
    };
    (rgb << 8) | (alpha.clamp(0.0, 1.0) * 255.0).round() as u32
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(feature = "native")]
    #[test]
    fn render_tiles_match_collision_triangles_across_interior_and_partial_tiles() {
        let (cols, rows) = (131usize, 70usize);
        let t = Terrain {
            columns: cols,
            rows,
            cell: 1.5,
            origin: [-80., -17.],
            heights: (0..(cols + 1) * (rows + 1))
                .map(|k| ((k * 23) % 31) as f32)
                .collect(),
            materials: vec![],
            bottom: -32.,
            water_level: Some(-3.),
            extra: BTreeMap::new(),
        };
        let encode = |tri: [Vec3; 3]| tri.map(|p| p.to_array().map(f32::to_bits));
        let mut expected = t.triangles().into_iter().map(encode).collect::<Vec<_>>();
        let mut from_tiles = Vec::new();
        let mut tiles = 0;
        for tile in t.render_tiles() {
            assert!(tile.len() * 3 <= 60000);
            from_tiles.extend(tile.into_iter().map(encode));
            tiles += 1;
        }
        assert_eq!(tiles, 6);
        assert_eq!(expected.len(), 2 * cols * rows + 4 * (cols + rows));
        expected.sort_unstable();
        from_tiles.sort_unstable();
        assert_eq!(from_tiles, expected);
    }

    #[test]
    fn terrain_uses_the_existing_server_diagonal_and_rejects_broken_maps() {
        let t = Terrain {
            columns: 1,
            rows: 1,
            cell: 4.0,
            origin: [0.0, 0.0],
            heights: vec![0.0, 2.0, 4.0, 10.0],
            materials: vec![],
            bottom: -10.0,
            water_level: Some(5.0),
            extra: BTreeMap::new(),
        };
        t.validate().unwrap();
        assert_eq!(t.height(1.0, 1.0), Some(1.5));
        assert_eq!(t.height(3.0, 3.0), Some(6.5));
        assert_eq!(t.height(-1.0, 0.0), None);
        assert_eq!(t.depth(1.0, 1.0), 3.5);
        assert!(Map::read(br#"{"parts":[{"p":[0,0,0],"s":[-1,1,1]}]}"#).is_err());
        assert_eq!(parse_color("#fff", 1.0), 0xffffffff);
    }
}
