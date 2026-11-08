use crate::protocol::Player;
use anyhow::{Result, ensure};
use glam::{Mat4, Quat, Vec3};
use serde::Deserialize;
use std::{collections::HashMap, ffi::c_void, ptr::NonNull};

#[repr(C)]
#[derive(Clone, Copy, Deserialize)]
struct Node {
    #[serde(default)]
    translation: [f32; 3],
    #[serde(default = "identity")]
    rotation: [f32; 4],
}
fn identity() -> [f32; 4] {
    Quat::IDENTITY.to_array()
}

#[derive(Deserialize)]
struct Binding {
    node: usize,
    #[serde(rename = "inverseBind")]
    inverse: Mat4,
}
#[derive(Deserialize)]
struct Track {
    node: usize,
    path: String,
    times: Vec<f32>,
    values: Vec<Vec<f32>>,
}
#[derive(Deserialize)]
struct Clip {
    duration: f32,
    channels: Vec<Track>,
}
#[derive(Deserialize)]
struct Data {
    nodes: Vec<Node>,
    bindings: Vec<Binding>,
    scale: f32,
    offset: Vec3,
    clips: HashMap<String, Clip>,
}

#[repr(C)]
struct NativeTrack {
    node: i32,
    width: i32,
    count: u32,
    times: *const f32,
    values: *const f32,
}
#[repr(C)]
struct NativeClip {
    duration: f32,
    loops: i32,
    gait: i32,
    count: u32,
    tracks: *const NativeTrack,
}
#[repr(C)]
struct Frame {
    body: i32,
    dance: i32,
    hold: i32,
    attack_clip: i32,
    slot: i32,
    dance_sequence: u64,
    attack_sequence: u64,
    dance_age: f32,
    speed: f32,
    y: f32,
    vy: f32,
    dt: f32,
    walking: i32,
    climbing: i32,
    idle: i32,
    walk_clip: i32,
}
unsafe extern "C" {
    fn ep_r6_create(clip_count: u32) -> *mut c_void;
    fn ep_r6_free(state: *mut c_void);
    fn ep_r6_animate(
        state: *mut c_void,
        clips: *const NativeClip,
        rest: *const Node,
        frame: *const Frame,
        pose: *mut Node,
    );
}
struct Playback(NonNull<c_void>);
impl Drop for Playback {
    fn drop(&mut self) {
        unsafe { ep_r6_free(self.0.as_ptr()) }
    }
}

// The FFI views point into these boxed, immutable arrays for the lifetime of Rig.
struct ClipStorage {
    _samples: Vec<(Box<[f32]>, Box<[f32]>)>,
    _tracks: Box<[NativeTrack]>,
}

pub struct Rig {
    nodes: [Node; 9],
    bindings: Vec<Binding>,
    names: HashMap<String, i32>,
    _storage: Vec<ClipStorage>,
    clips: Vec<NativeClip>,
    states: HashMap<String, Playback>,
    pub model: Mat4,
    pub hold_rotation: Quat,
}
impl Rig {
    pub fn load(path: &std::path::Path) -> Result<Self> {
        let data: Data = serde_json::from_slice(&std::fs::read(path)?)?;
        ensure!(
            data.nodes.len() == 9
                && data.bindings.len() == 6
                && (1..=256).contains(&data.clips.len()),
            "Invalid R6 rig."
        );
        for b in &data.bindings {
            ensure!(b.node < 9 && b.inverse.is_finite(), "Invalid R6 binding.");
        }
        let nodes: [Node; 9] = data
            .nodes
            .try_into()
            .map_err(|_| anyhow::anyhow!("Invalid R6 node count."))?;
        for n in &nodes {
            ensure!(
                Vec3::from(n.translation).is_finite()
                    && Quat::from_array(n.rotation).is_normalized(),
                "Invalid R6 rest pose."
            );
        }
        let hold_rotation = data
            .clips
            .get("ToolHold")
            .and_then(|c| {
                c.channels
                    .iter()
                    .find(|t| t.node == 5 && t.path == "rotation")
            })
            .and_then(|t| t.values.first())
            .filter(|v| v.len() == 4)
            .map(|v| Quat::from_slice(v).normalize())
            .unwrap_or(Quat::IDENTITY);
        let mut names = HashMap::new();
        let mut clips = Vec::new();
        let mut storage = Vec::new();
        for (name, clip) in data.clips {
            ensure!(
                clip.duration.is_finite() && clip.duration >= 0.,
                "Invalid R6 clip duration."
            );
            let mut samples = Vec::new();
            let mut tracks = Vec::new();
            for track in clip.channels {
                let width = match track.path.as_str() {
                    "rotation" => 4,
                    "translation" => 3,
                    _ => continue,
                };
                ensure!(
                    track.node < 9
                        && !track.times.is_empty()
                        && track.times.len() == track.values.len()
                        && track.times.iter().all(|t| t.is_finite())
                        && track.times.windows(2).all(|t| t[0] <= t[1])
                        && track.values.iter().all(|v| v.len() == width
                            && v.iter().all(|x| x.is_finite())
                            && (width != 4 || Quat::from_slice(v).is_normalized())),
                    "Invalid R6 animation track."
                );
                let times = track.times.into_boxed_slice();
                let values = track
                    .values
                    .into_iter()
                    .flatten()
                    .collect::<Vec<_>>()
                    .into_boxed_slice();
                tracks.push(NativeTrack {
                    node: track.node as i32,
                    width: width as i32,
                    count: times.len() as u32,
                    times: times.as_ptr(),
                    values: values.as_ptr(),
                });
                samples.push((times, values));
            }
            let tracks = tracks.into_boxed_slice();
            let gait = matches!(name.as_str(), "Walk" | "Run" | "SlowWalk");
            let loops = gait
                || name.starts_with("Dance")
                || matches!(
                    name.as_str(),
                    "Idle" | "Climb" | "Swim" | "SwimIdle" | "ToolHold" | "Sit"
                );
            names.insert(name, clips.len() as i32);
            clips.push(NativeClip {
                duration: clip.duration,
                loops: loops as i32,
                gait: gait as i32,
                count: tracks.len() as u32,
                tracks: tracks.as_ptr(),
            });
            storage.push(ClipStorage {
                _samples: samples,
                _tracks: tracks,
            });
        }
        ensure!(names.contains_key("Idle"), "Missing R6 idle clip.");
        Ok(Self {
            nodes,
            bindings: data.bindings,
            names,
            _storage: storage,
            clips,
            states: HashMap::new(),
            model: Mat4::from_scale_rotation_translation(
                Vec3::splat(data.scale),
                Quat::IDENTITY,
                data.offset,
            ),
            hold_rotation,
        })
    }
    fn clip(&self, name: &str) -> i32 {
        self.names.get(name).copied().unwrap_or(-1)
    }
    pub fn advance(&mut self, p: &Player, dt: f32) -> ([Mat4; 6], Mat4, Mat4) {
        // Match humanoid104's rendered motion, including Walk packets whose speed
        // selects the running clip. Preview actors use the normal idle clip.
        let name = if p.dead {
            "Idle"
        } else if p.state == "Sit" {
            "Sit"
        } else if p.swimming {
            if p.speed > 0.2 { "Swim" } else { "SwimIdle" }
        } else if p.state == "Climb" {
            "Climb"
        } else if p.fly {
            "Idle"
        } else if p.grounded || matches!(p.state.as_str(), "Walk" | "Run" | "Idle") {
            if p.speed > 10. {
                "Run"
            } else if p.speed > 0.15 {
                "Walk"
            } else {
                "Idle"
            }
        } else if p.state == "Jump" {
            "Jump"
        } else {
            "Fall"
        };
        let motion = p
            .extra
            .get("animation")
            .and_then(|v| v.as_str())
            .filter(|s| self.clip(s) >= 0)
            .unwrap_or(name);
        let emote = p.extra.get("emote");
        let dance = emote
            .and_then(|e| e["clip"].as_u64())
            .map(|id| self.clip(&format!("Dance{id}")))
            .unwrap_or(-1);
        let frame = Frame {
            body: *self.names.get(motion).unwrap_or(&self.names["Idle"]),
            dance,
            hold: self.clip("ToolHold"),
            attack_clip: self.clip(
                p.extra
                    .get("attackName")
                    .and_then(|v| v.as_str())
                    .unwrap_or(""),
            ),
            slot: p.equipped as i32,
            dance_sequence: emote.and_then(|e| e["n"].as_u64()).unwrap_or(0),
            attack_sequence: p.extra.get("attack").and_then(|v| v.as_u64()).unwrap_or(0),
            dance_age: emote.and_then(|e| e["age"].as_f64()).unwrap_or(0.) as f32,
            speed: p.speed,
            y: p.p[1],
            vy: p.v[1],
            dt,
            walking: matches!(name, "Run" | "Walk") as i32,
            climbing: (name == "Climb") as i32,
            idle: (name == "Idle" && !p.dead) as i32,
            walk_clip: self.clip("Walk"),
        };
        let count = self.clips.len() as u32;
        let state = self.states.entry(p.id.clone()).or_insert_with(|| {
            Playback(NonNull::new(unsafe { ep_r6_create(count) }).expect("allocate R6 playback"))
        });
        let mut pose = self.nodes;
        unsafe {
            ep_r6_animate(
                state.0.as_ptr(),
                self.clips.as_ptr(),
                self.nodes.as_ptr(),
                &frame,
                pose.as_mut_ptr(),
            )
        };
        let mut bones = [Mat4::IDENTITY; 9];
        for i in 2..9 {
            let n = pose[i];
            let local = Mat4::from_rotation_translation(
                Quat::from_array(n.rotation),
                Vec3::from(n.translation),
            );
            bones[i] = match i {
                2 => local,
                3 => bones[2] * local,
                _ => bones[3] * local,
            };
        }
        let root = Mat4::from_rotation_translation(Quat::from_array(p.q).normalize(), p.p.into())
            * self.model;
        let mut mesh = [Mat4::IDENTITY; 6];
        for (i, binding) in self.bindings.iter().enumerate() {
            mesh[i] = root * bones[binding.node] * binding.inverse;
        }
        (mesh, root * bones[5], root * bones[3])
    }
    pub fn retain(&mut self, ids: &[String]) {
        self.states.retain(|id, _| ids.contains(id));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn clip(node: usize, seconds: f32, start: f32, end: f32) -> Value {
        json!({"duration":seconds,"channels":[{"node":node,"path":"translation",
            "times":[0.,seconds],"values":[[start,0.,0.],[end,0.,0.]]}]})
    }
    fn rig_and_player() -> (Rig, Player) {
        let doc = json!({"nodes":vec![json!({});9],"scale":1.,"offset":[0.,0.,0.],
            "bindings": ([4,3,5,6,7,8].map(|node|json!({"node":node,"inverseBind":Mat4::IDENTITY.to_cols_array()}))),
            "clips":{"Idle":clip(4,1.,0.,0.),"Walk":clip(4,2.,0.,2.),"Run":clip(4,1.,10.,11.),
                     "Dance182435998":clip(4,1.,20.,21.),"ToolHold":clip(5,1.,3.,3.),
                     "ToolSlash":clip(5,0.2,8.,8.)}});
        let path = std::env::temp_dir().join(format!("r6-parity-{}.json", uuid::Uuid::new_v4()));
        std::fs::write(&path, serde_json::to_vec(&doc).unwrap()).unwrap();
        let rig = Rig::load(&path).unwrap();
        std::fs::remove_file(path).unwrap();
        let p = serde_json::from_value(
            json!({"id":"p","p":[0.,0.,0.],"q":[0.,0.,0.,1.],"state":"Idle"}),
        )
        .unwrap();
        (rig, p)
    }
    #[test]
    fn gait_phase_survives_equipping_and_running() {
        let (mut rig, mut p) = rig_and_player();
        p.state = "Walk".into();
        p.speed = 8.;
        let (body, _, _) = rig.advance(&p, 0.5);
        assert!((body[0].w_axis.x - 0.5).abs() < 0.0001);
        p.equipped = 1;
        let (body, hand, _) = rig.advance(&p, 0.45);
        assert!((body[0].w_axis.x - 0.95).abs() < 0.0001);
        assert!((hand.w_axis.x - 3.).abs() < 0.0001);
        p.speed = 16.;
        let (body, _, _) = rig.advance(&p, 0.2);
        assert!((body[0].w_axis.x - (10. + 0.95 / 2. + 0.2)).abs() < 0.0001);
        p.extra.insert("attack".into(), json!(1));
        p.extra.insert("attackName".into(), json!("ToolSlash"));
        let (_, hand, _) = rig.advance(&p, 0.16);
        assert!((hand.w_axis.x - 8.).abs() < 0.0001);
        rig.advance(&p, 0.05);
        let (_, hand, _) = rig.advance(&p, 0.30);
        assert!((hand.w_axis.x - 3.).abs() < 0.0001);
    }
    #[test]
    fn late_joined_dance_starts_at_server_age_and_cancels_on_motion() {
        let (mut rig, mut p) = rig_and_player();
        p.extra
            .insert("emote".into(), json!({"clip":182435998,"n":1,"age":0.75}));
        let (body, _, _) = rig.advance(&p, 0.);
        assert!((body[0].w_axis.x - 20.75).abs() < 0.0001);
        let (body, _, _) = rig.advance(&p, 0.4);
        assert!((body[0].w_axis.x - 20.15).abs() < 0.0001);
        p.state = "Walk".into();
        p.speed = 8.;
        rig.advance(&p, 0.32);
        p.state = "Idle".into();
        p.speed = 0.;
        let (body, _, _) = rig.advance(&p, 0.32);
        assert!(body[0].w_axis.x.abs() < 0.0001);
    }
}
