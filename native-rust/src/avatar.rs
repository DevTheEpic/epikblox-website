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
    fn ep_model_bounds(path: *const c_char, low: *mut f32, high: *mut f32) -> i32;
    fn ep_attachment(path: *const c_char, matrix: *const f32);
    fn ep_preview_begin(w: f32, h: f32, eye: *const f32, target: *const f32, color: u32);
    fn ep_preview_end(x: f32, y: f32, w: f32, h: f32);
}
fn c(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap()
}
fn file(path: &Option<PathBuf>) -> CString {
    c(path.as_ref().and_then(|p| p.to_str()).unwrap_or(""))
}
pub struct Avatars {
    meshes: Vec<i32>,
    rig: Rig,
    epoch: u32,
    assets: PathBuf,
}
impl Avatars {
    pub fn load(assets: &Path) -> Result<Self> {
        let data: Value = serde_json::from_slice(&std::fs::read(assets.join("avatar.json"))?)?;
        let mut meshes = vec![];
        for item in data.as_array().context("Missing avatar data.")? {
            let path = assets.join(item["file"].as_str().context("Missing avatar mesh.")?);
            let mesh = unsafe { ep_ept(c(path.to_str().context("Invalid asset path.")?).as_ptr()) };
            ensure!(mesh >= 0, "Could not load avatar.");
            meshes.push(mesh);
        }
        ensure!(meshes.len() == 6, "Invalid R6 avatar.");
        Ok(Self {
            meshes,
            rig: Rig::load(&assets.join("avatar-rig.json"))?,
            epoch: unsafe { ep_scene_epoch() },
            assets: assets.into(),
        })
    }
    pub fn draw(
        &mut self,
        player: &Player,
        appearance: &Appearance,
        dt: f32,
        visible: bool,
    ) -> Result<Mat4> {
        if self.epoch != unsafe { ep_scene_epoch() } {
            *self = Self::load(&self.assets)?;
        }
        let (bones, hand) = self.rig.advance(player, dt);
        if visible {
            let face = file(&appearance.face);
            let shirt = file(&appearance.shirt);
            let pants = file(&appearance.pants);
            let tshirt = file(&appearance.tshirt);
            for (i, mesh) in self.meshes.iter().enumerate() {
                let key = [
                    "head", "torso", "rightarm", "leftarm", "rightleg", "leftleg",
                ][i];
                let fallback = [
                    "#f5cd30", "#0d69ac", "#f5cd30", "#f5cd30", "#4b974b", "#4b974b",
                ][i];
                let color = crate::map::parse_color(
                    player
                        .colors
                        .get(key)
                        .map(String::as_str)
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
                let mut low = [0.; 3];
                let mut high = [0.; 3];
                if unsafe {
                    ep_avatar_bounds(self.meshes[index], low.as_mut_ptr(), high.as_mut_ptr())
                } == 0
                {
                    continue;
                }
                let low = Vec3::from(low);
                let high = Vec3::from(high);
                let size = high - low;
                let center = (low + high) / 2.;
                let mut p = center;
                let scale;
                let mut rotation = Quat::IDENTITY;
                match accessory.builtin.as_str() {
                    "cheez-hat" => {
                        scale = Vec3::splat(size.x * 0.75);
                        p.y = high.y;
                    }
                    "cone" => {
                        scale = Vec3::splat(size.x * 1.5);
                        p.y = high.y - size.y * 0.32;
                    }
                    "teapot-hat" => {
                        scale = Vec3::new(size.x * 0.65, size.y * 0.83, size.z * 0.65);
                        p.y = center.y + size.y * 0.26;
                    }
                    "2026-epikblox-visor" => {
                        scale = Vec3::new(
                            size.x * 1.12 / 1.28793,
                            size.x * 1.12 / 1.28793,
                            size.z * 1.07 / 1.0158,
                        ) * 0.92;
                        p.y = high.y - size.y * 0.27;
                        p.z += 0.1781 * scale.z;
                    }
                    _ => {
                        let path = c(accessory.file.to_str().unwrap_or(""));
                        let mut a = [0.; 3];
                        let mut b = [0.; 3];
                        if unsafe { ep_model_bounds(path.as_ptr(), a.as_mut_ptr(), b.as_mut_ptr()) }
                            == 0
                        {
                            continue;
                        }
                        let source_size = Vec3::from(b) - Vec3::from(a);
                        let source_center = (Vec3::from(a) + Vec3::from(b)) / 2.;
                        let factor = if index == 0 {
                            size.x * 1.1
                                / source_size
                                    .x
                                    .max(source_size.z)
                                    .max(source_size.y * 0.5)
                                    .max(0.001)
                        } else {
                            size.y * 1.1 / source_size.max_element().max(0.001)
                        };
                        let fit = |key: &str, default: [f32; 3]| {
                            serde_json::from_value::<[f32; 3]>(accessory.fit[key].clone())
                                .unwrap_or(default)
                        };
                        scale = Vec3::from(fit("scale", [1.; 3])) * factor;
                        let angles =
                            Vec3::from(fit("rotation", [0.; 3])) * std::f32::consts::PI / 180.;
                        rotation =
                            Quat::from_euler(glam::EulerRot::XYZ, angles.x, angles.y, angles.z);
                        p += Vec3::from(fit("position", [0.; 3]));
                        if index == 0 {
                            p.y = high.y - size.y * 0.2 + source_size.y * scale.y / 2.;
                        }
                        let transform = bones[index]
                            * Mat4::from_scale_rotation_translation(scale, rotation, p)
                            * Mat4::from_translation(-source_center);
                        unsafe {
                            ep_attachment(path.as_ptr(), transform.to_cols_array().as_ptr());
                        }
                        continue;
                    }
                }
                let transform =
                    bones[index] * Mat4::from_scale_rotation_translation(scale, rotation, p);
                unsafe {
                    ep_attachment(
                        c(accessory.file.to_str().unwrap_or("")).as_ptr(),
                        transform.to_cols_array().as_ptr(),
                    );
                }
            }
        }
        Ok(hand)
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
