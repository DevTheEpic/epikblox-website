use crate::{
    appearance::{Appearance, Appearances},
    protocol::Player,
    rig::Rig,
    ui::{Frame, Rect, Theme},
};
use anyhow::{Context, Result, ensure};
use glam::{Mat4, Quat, Vec3};
use serde_json::{Value, json};
use std::{
    ffi::{CString, c_char},
    path::{Path, PathBuf},
};
unsafe extern "C" {
    fn ep_ept(path: *const c_char) -> i32;
    fn ep_scene_epoch() -> u32;
    fn ep_avatar(
        mesh: i32,
        matrix: *const f32,
        color: u32,
        part: i32,
        face: *const c_char,
        shirt: *const c_char,
        pants: *const c_char,
        tshirt: *const c_char,
    );
    fn ep_avatar_bounds(mesh: i32, low: *mut f32, high: *mut f32) -> i32;
    fn ep_fitted_accessory(
        path: *const c_char,
        builtin: i32,
        part: i32,
        bone: *const f32,
        bounds: *const f32,
        units: f32,
        fit: *const f32,
    );
    fn ep_held_tools(
        slot: u32,
        hand: *const f32,
        torso: *const f32,
        hold_quaternion: *const f32,
        grip: *const f32,
        radio_playing: i32,
        drinking: i32,
        first_person: i32,
    );
    fn ep_preview_begin(w: f32, h: f32, eye: *const f32, target: *const f32, color: u32);
    fn ep_preview_end(x: f32, y: f32, w: f32, h: f32);
}
fn c(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap()
}
fn file(path: &Option<PathBuf>) -> CString {
    c(path.as_ref().and_then(|p| p.to_str()).unwrap_or(""))
}
#[derive(serde::Deserialize)]
struct Grip {
    position: [f32; 3],
    rotation: [f32; 4],
    scale: f32,
}
pub struct HeldTools {
    bones: [Mat4; 6],
    hand: Mat4,
    torso: Mat4,
    hold: Quat,
    grip: [f32; 8],
    slot: u32,
    radio: bool,
    drinking: bool,
}
impl HeldTools {
    pub fn body_matrices(&self) -> &[Mat4; 6] {
        &self.bones
    }
    pub fn draw(&self, first_person: bool) {
        unsafe {
            ep_held_tools(
                self.slot,
                self.hand.to_cols_array().as_ptr(),
                self.torso.to_cols_array().as_ptr(),
                self.hold.to_array().as_ptr(),
                self.grip.as_ptr(),
                self.radio as i32,
                self.drinking as i32,
                first_person as i32,
            )
        }
    }
}
pub struct Avatars {
    meshes: Vec<i32>,
    bounds: Vec<[f32; 6]>,
    grips: Vec<Grip>,
    rig: Rig,
    epoch: u32,
    assets: PathBuf,
}
impl Avatars {
    pub fn body_mesh(&self, index: usize) -> i32 {
        self.meshes[index]
    }
    pub fn body_bounds(&self, index: usize) -> [f32; 6] {
        self.bounds[index]
    }
    pub fn head_center(&self, bones: &[Mat4; 6]) -> Vec3 {
        let [x0, y0, z0, x1, y1, z1] = self.body_bounds(0);
        let center = (Vec3::new(x0, y0, z0) + Vec3::new(x1, y1, z1)) * 0.5;
        bones[0].transform_point3(center)
    }
    pub fn load(assets: &Path) -> Result<Self> {
        let data: Value = serde_json::from_slice(&std::fs::read(assets.join("avatar.json"))?)?;
        let mut meshes = vec![];
        let mut bounds = vec![];
        for item in data.as_array().context("Missing avatar data.")? {
            let path = assets.join(item["file"].as_str().context("Missing avatar mesh.")?);
            let mesh = unsafe { ep_ept(c(path.to_str().context("Invalid asset path.")?).as_ptr()) };
            ensure!(mesh >= 0, "Could not load avatar.");
            let (mut low, mut high) = ([0.; 3], [0.; 3]);
            ensure!(
                unsafe { ep_avatar_bounds(mesh, low.as_mut_ptr(), high.as_mut_ptr()) } != 0,
                "Could not measure R6 mesh."
            );
            bounds.push([low[0], low[1], low[2], high[0], high[1], high[2]]);
            meshes.push(mesh);
        }
        ensure!(meshes.len() == 6, "Invalid R6 avatar.");
        Ok(Self {
            meshes,
            bounds,
            grips: serde_json::from_slice(&std::fs::read(assets.join("grips.json"))?)?,
            rig: Rig::load(&assets.join("avatar-rig.json"))?,
            epoch: unsafe { ep_scene_epoch() },
            assets: assets.into(),
        })
    }
    pub fn draw_body_pose(&self, player: &Player, appearance: &Appearance, bones: &[Mat4; 6], hide_head: bool) {
        let face = file(&appearance.face);
        let shirt = file(&appearance.shirt);
        let pants = file(&appearance.pants);
        let tshirt = file(&appearance.tshirt);
        for (i, mesh) in self.meshes.iter().enumerate() {
            if hide_head && i == 0 { continue; }
            let key = [
                "head", "torso", "rightarm", "leftarm", "rightleg", "leftleg",
            ][i];
            let fallback = [
                "#f5cd30", "#0d69ac", "#f5cd30", "#f5cd30", "#4b974b", "#4b974b",
            ][i];
            let paint = if matches!(i, 1 | 4 | 5)
                && player
                    .extra
                    .get("material")
                    .and_then(Value::as_str)
                    .is_none_or(|s| s == "normal")
            {
                player
                    .extra
                    .get("paintColor")
                    .and_then(Value::as_str)
                    .or_else(|| player.extra.get("team").and_then(Value::as_str))
            } else {
                None
            };
            let color = crate::map::parse_color(
                paint
                    .or_else(|| player.colors.get(key).map(String::as_str))
                    .unwrap_or(fallback),
                1.,
            );
            unsafe {
                ep_avatar(
                    *mesh,
                    bones[i].to_cols_array().as_ptr(),
                    color,
                    i as i32,
                    face.as_ptr(),
                    shirt.as_ptr(),
                    pants.as_ptr(),
                    tshirt.as_ptr(),
                );
            }
        }
        for accessory in &appearance.accessories {
            let index = accessory.attach.min(5);
            if hide_head && index == 0 { continue; }
            let builtin = match accessory.builtin.as_str() {
                "cheez-hat" => 1,
                "cone" => 2,
                "teapot-hat" => 3,
                "2026-epikblox-visor" => 4,
                _ => 0,
            };
            let mut fit = [0., 0., 0., 0., 0., 0., 1., 1., 1.];
            for (axis, key) in ["position", "rotation", "scale"].iter().enumerate() {
                if let Some(values) = accessory.fit[*key].as_array() {
                    for (i, value) in values.iter().take(3).enumerate() {
                        if let Some(v) = value.as_f64() {
                            fit[axis * 3 + i] = v as f32;
                        }
                    }
                }
            }
            let path = c(accessory.file.to_str().unwrap_or(""));
            unsafe {
                ep_fitted_accessory(
                    path.as_ptr(),
                    builtin,
                    index as i32,
                    bones[index].to_cols_array().as_ptr(),
                    self.bounds[index].as_ptr(),
                    1. / self.rig.model.x_axis.length(),
                    fit.as_ptr(),
                )
            }
        }
    }
    pub fn draw(
        &mut self,
        player: &Player,
        appearance: &Appearance,
        dt: f32,
        visible: bool,
    ) -> Result<HeldTools> {
        let pose = self.pose(player, dt)?;
        if visible {
            self.draw_body_pose(player, appearance, pose.body_matrices(), false);
        }
        Ok(pose)
    }
    pub fn pose(&mut self, player: &Player, dt: f32) -> Result<HeldTools> {
        if self.epoch != unsafe { ep_scene_epoch() } {
            *self = Self::load(&self.assets)?;
        }
        let (bones, hand, torso) = self.rig.advance(player, dt);
        let mut grip = [0., 0., 0., 0., 0., 0., 1., 1.];
        if let Some(g) = player
            .equipped
            .checked_sub(1)
            .and_then(|index| self.grips.get(index as usize))
        {
            grip[..3].copy_from_slice(&g.position);
            grip[3..7].copy_from_slice(&g.rotation);
            grip[7] = g.scale;
        }
        Ok(HeldTools {
            bones,
            hand,
            torso,
            grip,
            hold: self.rig.hold_rotation,
            slot: player.equipped,
            radio: player.extra.get("boombox").is_some_and(Value::is_object),
            drinking: player
                .extra
                .get("epikCola")
                .and_then(|v| v["age"].as_f64())
                .is_some_and(|age| (0. ..3.).contains(&age)),
        })
    }
    pub fn retain(&mut self, ids: &[String]) {
        self.rig.retain(ids);
    }
}
pub struct Preview {
    pub draft: Option<Appearance>,
    pub face_override: Option<PathBuf>,
    avatars: Option<Avatars>,
    yaw: f32,
    pitch: f32,
    distance: f32,
    dragging: bool,
    last: [f32; 2],
    pub three_d: bool,
}
impl Default for Preview {
    fn default() -> Self {
        Self {
            draft: None,
            face_override: None,
            avatars: None,
            yaw: 0.4,
            pitch: 0.08,
            distance: 11.,
            dragging: false,
            last: [0.; 2],
            three_d: true,
        }
    }
}
impl Preview {
    pub fn draw(
        &mut self,
        assets: &Path,
        appearances: &mut Appearances,
        user: &Value,
        colors: &Value,
        face: &str,
        revision: u64,
        r: Rect,
        t: Theme,
        f: &Frame,
    ) -> Result<()> {
        if r.y + r.h < 56. || r.y > f.height as f32 {
            return Ok(());
        }
        if r.contains(f.mx, f.my) && f.left != 0 {
            self.dragging = true;
            self.last = [f.mx, f.my];
        }
        if f.right == 0 && f.left == 0 {
            let down = unsafe { raylib_sys::IsMouseButtonDown(0) };
            if !down {
                self.dragging = false;
            }
        }
        if self.dragging {
            self.yaw += (f.mx - self.last[0]) * 0.01;
            self.pitch = (self.pitch + (f.my - self.last[1]) * 0.01).clamp(-1.2, 1.2);
            self.last = [f.mx, f.my];
        }
        if r.contains(f.mx, f.my) {
            self.distance = (self.distance * (-f.wheel * 0.1).exp()).clamp(6., 20.);
        }
        let name = user["username"].as_str().unwrap_or("");
        let mut appearance = self.draft.clone().unwrap_or_else(|| {
            appearances.get(
                name,
                &format!("{revision}:{}", user["data"]["equippedItems"]),
            )
        });
        if matches!(face, "Smile" | "Frown") {
            appearance.face = Some(assets.join(if face == "Frown" {
                "frown.png"
            } else {
                "face.png"
            }));
        } else if let Some(path) = &self.face_override {
            appearance.face = Some(path.clone());
        }
        let mut player: Player = serde_json::from_value(
            json!({"id":"avatar-preview","name":name,"p":[0.,0.,0.],"q":[0.,0.,0.,1.],"state":"Idle","colors":colors}),
        )?;
        player.extra.insert(
            "equippedItems".into(),
            user["data"]["equippedItems"].clone(),
        );
        if self.avatars.is_none() {
            self.avatars = Some(Avatars::load(assets)?);
        }
        let target = Vec3::new(0., 3., 0.);
        let eye = target
            + Vec3::new(
                self.yaw.sin() * self.pitch.cos(),
                self.pitch.sin(),
                self.yaw.cos() * self.pitch.cos(),
            ) * self.distance;
        unsafe {
            ep_preview_begin(
                r.w,
                r.h,
                eye.to_array().as_ptr(),
                target.to_array().as_ptr(),
                t.panel,
            );
        }
        let result = self
            .avatars
            .as_mut()
            .unwrap()
            .draw(&player, &appearance, f.dt, true);
        unsafe {
            ep_preview_end(r.x, r.y, r.w, r.h);
        }
        result.map(|_| ())
    }
}
