use super::{Edit, Editor, panels::panel_title};
use crate::ui::{self, Frame, Rect, Theme};
use serde_json::{Value, json};

const ASSETS: [&str; 4] = ["tick", "boing", "bass", "impact"];
#[derive(Default)]
pub(super) struct EnvironmentFields {
    name: String,
    xyz: [String; 3],
    radius: String,
    volume: String,
    asset: usize,
    enabled: bool,
    hour: String,
}
impl Editor {
    pub(super) fn environment_rows(&self) -> Vec<(String, String, &'static str)> {
        let mut rows = vec![("$lighting".into(), "Lighting".into(), "Lighting")];
        for item in self.document["world"]["sounds"]
            .as_array()
            .into_iter()
            .flatten()
        {
            if let (Some(id), Some(name)) = (item["id"].as_str(), item["name"].as_str()) {
                rows.push((id.into(), name.into(), "Sound"));
            }
        }
        rows
    }
    pub(super) fn select_lighting(&mut self) {
        self.select_environment("$lighting");
    }
    pub(super) fn select_environment(&mut self, id: &str) -> bool {
        if id == "$lighting" {
            self.select(json!({"id":id,"name":"Lighting"}));
            return true;
        }
        let Some(obj) = self.document["world"]["sounds"]
            .as_array()
            .and_then(|a| a.iter().find(|s| s["id"] == id))
            .cloned()
        else {
            return false;
        };
        self.select(obj);
        true
    }
    pub(super) fn refresh_environment_fields(&mut self, obj: &Value) {
        if obj["id"] == "$lighting" {
            self.environment.hour = self.document["world"]["lighting"]["hour"]
                .as_f64()
                .unwrap_or(14.)
                .to_string();
        } else if obj["asset"].is_string() {
            let e = &mut self.environment;
            e.name = obj["name"].as_str().unwrap_or("Sound").into();
            e.xyz = std::array::from_fn(|i| obj["p"][i].as_f64().unwrap_or(0.).to_string());
            e.radius = obj["radius"].as_f64().unwrap_or(48.).to_string();
            e.volume = obj["volume"].as_f64().unwrap_or(0.5).to_string();
            e.enabled = obj["enabled"].as_bool().unwrap_or(true);
            e.asset = ASSETS.iter().position(|a| obj["asset"] == *a).unwrap_or(0);
        }
    }
    pub(super) fn insert_sound(&mut self) {
        let before = self.document["world"]["sounds"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        if before.len() >= 8 {
            self.error = "A place can contain up to eight sound emitters.".into();
            return;
        }
        let mut after = before.clone();
        let id = uuid::Uuid::new_v4().to_string();
        let p = self
            .before
            .get("p")
            .unwrap_or(&self.document["world"]["spawn"])
            .clone();
        let mut obj = json!({"id":id,"name":"Sound","p":p,"asset":"tick","volume":0.5,"radius":48,"enabled":true});
        if self.document["world"]["models"]
            .as_array()
            .is_some_and(|m| m.iter().any(|m| m["id"] == self.before["id"]))
        {
            obj["parent"] = self.before["id"].clone();
        }
        after.push(obj);
        self.apply(
            Edit {
                id: "$sounds".into(),
                before: json!(before),
                after: json!(after),
            },
            0,
        );
        self.select_environment(&id);
    }
    pub(super) fn environment_properties(
        &mut self,
        f: &Frame,
        r: Rect,
        t: Theme,
        pending: bool,
    ) -> bool {
        let Some(id) = self.selected.clone() else {
            return false;
        };
        let light = id == "$lighting";
        if !light
            && !self.document["world"]["sounds"]
                .as_array()
                .is_some_and(|a| a.iter().any(|s| s["id"] == id))
        {
            return false;
        }
        ui::fill(r, t.panel);
        panel_title(Rect::new(r.x, r.y, r.w, 26.), "Properties", t);
        let rect = Rect::new(r.x + 1., r.y + 26., r.w - 2., (r.h - 26.).max(0.));
        if rect.h < 1. {
            return true;
        }
        if rect.contains(f.mx, f.my) {
            self.property_scroll -= f.wheel * 30.;
        }
        self.property_scroll = self.property_scroll.clamp(
            0.,
            ((if light { 135_f32 } else { 385_f32 }) - rect.h).max(0.),
        );
        ui::clip(rect);
        let x = rect.x + 8.;
        let w = (rect.w - 16.).max(1.);
        let y = rect.y + 7. - self.property_scroll;
        let e = &mut self.environment;
        ui::label(
            x,
            y,
            16,
            w,
            if light {
                "World lighting"
            } else {
                "Spatial sound"
            },
            t.fg,
        );
        let mut field = |key, dy, label: &str, value: &mut String, max| {
            ui::label(x, y + dy + 4., 15, 65., label, t.fg);
            self.typing |= ui::field(
                key,
                Rect::new(x + 66., y + dy, (w - 66.).max(1.), 25.),
                value,
                0,
                max,
            );
        };
        if light {
            field(2701, 27., "Hour", &mut e.hour, 8);
            if ui::button(2702, Rect::new(x, y + 60., w, 28.), "Apply hour", !pending) {
                match e.hour.parse::<f64>() {
                    Ok(hour) if (0. ..24.).contains(&hour) => {
                        self.apply(
                            Edit {
                                id: "$lighting".into(),
                                before: self.document["world"]["lighting"].clone(),
                                after: json!({"hour":hour}),
                            },
                            0,
                        );
                        self.select_lighting();
                    }
                    _ => self.error = "Enter an hour from 0 up to 24 (for example 18.5).".into(),
                }
            }
            if ui::outline(
                2703,
                Rect::new(x, y + 92., w, 28.),
                "Use game clock",
                !pending && !self.document["world"]["lighting"].is_null(),
            ) {
                self.apply(
                    Edit {
                        id: "$lighting".into(),
                        before: self.document["world"]["lighting"].clone(),
                        after: Value::Null,
                    },
                    0,
                );
                self.select_lighting();
            }
        } else {
            field(2710, 27., "Name", &mut e.name, 60);
            for (i, label) in ["X", "Y", "Z"].iter().enumerate() {
                field(
                    2711 + i as i32,
                    57. + i as f32 * 29.,
                    label,
                    &mut e.xyz[i],
                    16,
                );
            }
            field(2714, 145., "Radius", &mut e.radius, 12);
            field(2715, 175., "Volume", &mut e.volume, 12);
            if ui::outline(
                2716,
                Rect::new(x, y + 207., w, 28.),
                &format!("Asset  {}", ASSETS[e.asset]),
                !pending,
            ) {
                e.asset = (e.asset + 1) % ASSETS.len();
            }
            if ui::outline(
                2717,
                Rect::new(x, y + 239., w, 28.),
                if e.enabled { "Enabled" } else { "Disabled" },
                !pending,
            ) {
                e.enabled = !e.enabled;
            }
            if ui::button(
                2718,
                Rect::new(x, y + 271., w, 28.),
                "Apply sound",
                !pending,
            ) {
                let xyz = e
                    .xyz
                    .iter()
                    .map(|s| s.parse::<f64>())
                    .collect::<Result<Vec<_>, _>>();
                if let (Ok(xyz), Ok(radius), Ok(volume)) =
                    (xyz, e.radius.parse::<f64>(), e.volume.parse::<f64>())
                    && xyz.iter().all(|n| (-2048. ..=2048.).contains(n))
                    && (1. ..=512.).contains(&radius)
                    && (0. ..=1.).contains(&volume)
                    && !e.name.trim().is_empty()
                {
                    let before = self.document["world"]["sounds"]
                        .as_array()
                        .cloned()
                        .unwrap_or_default();
                    let mut after = before.clone();
                    if let Some(s) = after.iter_mut().find(|s| s["id"] == id) {
                        s["name"] = json!(e.name.trim());
                        s["p"] = json!(xyz);
                        s["radius"] = json!(radius);
                        s["volume"] = json!(volume);
                        s["asset"] = json!(ASSETS[e.asset]);
                        s["enabled"] = json!(e.enabled);
                    }
                    self.apply(
                        Edit {
                            id: "$sounds".into(),
                            before: json!(before),
                            after: json!(after),
                        },
                        0,
                    );
                    self.select_environment(&id);
                } else {
                    self.error =
                        "Enter valid coordinates, a name, radius 1–512 and volume 0–1.".into();
                }
            }
        }
        ui::unclip();
        true
    }
}
