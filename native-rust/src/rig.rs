use crate::protocol::Player;
use anyhow::{Result, ensure};
use glam::{Mat4, Quat, Vec3};
use serde::Deserialize;
use std::collections::HashMap;
#[derive(Clone, Copy, Deserialize)]
struct Node {
    #[serde(default)]
    translation: Vec3,
    #[serde(default = "identity")]
    rotation: Quat,
}
fn identity() -> Quat {
    Quat::IDENTITY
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
struct Playback {
    clip: String,
    slot: u32,
    attack: u64,
    time: f32,
    tool: f32,
    transition: f32,
    current: Vec<Node>,
    previous: Vec<Node>,
}
pub struct Rig {
    data: Data,
    states: HashMap<String, Playback>,
    pub model: Mat4,
}
impl Rig {
    pub fn load(path: &std::path::Path) -> Result<Self> {
        let data: Data = serde_json::from_slice(&std::fs::read(path)?)?;
        ensure!(
            data.nodes.len() == 9 && data.bindings.len() == 6,
            "Invalid R6 rig."
        );
        for binding in &data.bindings {
            ensure!(
                binding.node < 9 && binding.inverse.is_finite(),
                "Invalid R6 binding."
            );
        }
        for clip in data.clips.values() {
            for t in &clip.channels {
                ensure!(
                    !t.times.is_empty() && t.times.len() == t.values.len() && t.node < 9,
                    "Invalid animation track."
                );
            }
        }
        let model = Mat4::from_scale_rotation_translation(
            Vec3::splat(data.scale),
            Quat::IDENTITY,
            data.offset,
        );
        Ok(Self {
            data,
            states: HashMap::new(),
            model,
        })
    }
    pub fn advance(&mut self, player: &Player, dt: f32) -> ([Mat4; 6], Mat4) {
        let clip = player
            .extra
            .get("animation")
            .and_then(|v| v.as_str())
            .unwrap_or(&player.state)
            .to_owned();
        let attack = player
            .extra
            .get("attack")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let armed = player.equipped > 0;
        let state = self
            .states
            .entry(player.id.clone())
            .or_insert_with(|| Playback {
                clip: String::new(),
                slot: 0,
                attack: 0,
                time: 0.,
                tool: 0.,
                transition: 0.,
                current: self.data.nodes.clone(),
                previous: self.data.nodes.clone(),
            });
        if state.clip != clip || state.slot != player.equipped {
            state.previous = state.current.clone();
            state.transition = 0.;
            if state.clip != clip {
                state.time = 0.;
            }
            state.clip = clip.clone();
            state.slot = player.equipped;
        }
        let speed = if clip == "Walk" || clip == "Run" {
            (player.speed / 16.).clamp(0., 2.5)
        } else if clip == "Climb" {
            (player.speed / 11.2).clamp(0., 2.)
        } else {
            1.
        };
        state.time += dt * speed;
        state.tool += dt;
        state.transition += dt;
        if attack != state.attack {
            state.attack = attack;
            state.tool = 0.;
        }
        let mut target = self.data.nodes.clone();
        sample(&self.data, &mut target, &clip, state.time, false, armed);
        if armed {
            let mut action = player
                .extra
                .get("attackName")
                .and_then(|v| v.as_str())
                .unwrap_or("ToolHold");
            if !self
                .data
                .clips
                .get(action)
                .is_some_and(|c| state.tool <= c.duration)
            {
                action = "ToolHold";
            }
            sample(&self.data, &mut target, action, state.tool, true, false);
        }
        let t = (state.transition / 0.16).min(1.);
        let t = t * t * (3. - 2. * t);
        for (i, node) in target.iter().enumerate() {
            state.current[i].translation = state.previous[i].translation.lerp(node.translation, t);
            state.current[i].rotation = state.previous[i].rotation.slerp(node.rotation, t);
        }
        let mut bones = [Mat4::IDENTITY; 9];
        for i in 2..9 {
            let n = state.current[i];
            bones[i] = Mat4::from_rotation_translation(n.rotation, n.translation);
            if i >= 4 {
                bones[i] = bones[3] * bones[i];
            } else if i == 3 {
                bones[i] = bones[2] * bones[i];
            }
        }
        let root = Mat4::from_rotation_translation(
            Quat::from_array(player.q).normalize(),
            player.p.into(),
        ) * self.model;
        let mut mesh = [Mat4::IDENTITY; 6];
        for (i, binding) in self.data.bindings.iter().enumerate() {
            mesh[i] = root * bones[binding.node] * binding.inverse;
        }
        (mesh, root * bones[5])
    }
    pub fn retain(&mut self, ids: &[String]) {
        self.states.retain(|id, _| ids.contains(id));
    }
}
fn sample(data: &Data, pose: &mut [Node], name: &str, seconds: f32, arm_only: bool, armed: bool) {
    let Some(clip) = data.clips.get(name) else {
        return;
    };
    let looping = matches!(
        name,
        "Idle" | "Walk" | "Run" | "SlowWalk" | "Climb" | "Swim" | "SwimIdle" | "ToolHold"
    );
    let time = if looping && clip.duration > 0. {
        seconds.max(0.) % clip.duration
    } else {
        seconds.clamp(0., clip.duration.max(0.))
    };
    for track in &clip.channels {
        if arm_only && track.node != 5 || !arm_only && armed && track.node == 5 {
            continue;
        }
        let a = track.times.partition_point(|t| *t < time).saturating_sub(1);
        let b = (a + 1).min(track.times.len() - 1);
        let t = if track.times[b] > track.times[a] {
            ((time - track.times[a]) / (track.times[b] - track.times[a])).clamp(0., 1.)
        } else {
            0.
        };
        let va = &track.values[a];
        let vb = &track.values[b];
        if track.path == "rotation" && va.len() == 4 && vb.len() == 4 {
            pose[track.node].rotation = Quat::from_slice(va).slerp(Quat::from_slice(vb), t);
        } else if track.path == "translation" && va.len() == 3 && vb.len() == 3 {
            pose[track.node].translation = Vec3::from_slice(va).lerp(Vec3::from_slice(vb), t);
        }
    }
}
