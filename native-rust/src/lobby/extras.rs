use super::*;
use crate::appearance::{Accessory, Appearance};
use std::io::Read;

impl Lobby {
    fn form_value(&self, key: &str) -> String {
        self.form.get(key).cloned().unwrap_or_default()
    }
    fn form_field(&mut self, key: &str, id: i32, r: Rect, limit: usize) {
        ui::field(id, r, self.form.entry(key.into()).or_default(), 0, limit);
    }
    pub(super) fn info(&mut self, name: &str, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        let title = match name {
            "news" => "BrickNews",
            "parents" => "Parents",
            "downloads" => "Downloads",
            _ => "Parents Guide",
        };
        ui::label(x, y, 32, w, title, t.fg);
        let mut yy = y + 60.;
        if name.starts_with("parents") {
            for (i, (key, label)) in [
                ("guide", "Guide"),
                ("safety", "Safety"),
                ("faqs", "FAQs"),
                ("membership", "Accounts"),
                ("learning", "Learning"),
                ("community", "Community"),
            ]
            .iter()
            .enumerate()
            {
                let cw = (w - 25.) / 6.;
                if ui::outline(
                    1200 + i as i32,
                    Rect::new(x + i as f32 * (cw + 5.), yy, cw, 36.),
                    label,
                    true,
                ) {
                    self.navigate(Page::Info(format!("parents-{key}")));
                }
            }
            yy += 60.;
        }
        if name == "downloads" {
            ui::label(
                x,
                yy,
                23,
                w,
                &format!("Installed: EpikBlox Native {}", env!("CARGO_PKG_VERSION")),
                t.fg,
            );
            yy += 46.;
        }
        let content = std::fs::read_to_string(self.assets.join(format!("{name}.txt")))
            .unwrap_or_else(|_| "This page could not load. Please update EpikBlox.".into());
        for paragraph in content.split("\n\n") {
            ui::label(x, yy, 19, w, paragraph, t.fg);
            yy += ui::text_height(19., w, paragraph) + 18.;
        }
        if name == "downloads" {
            if ui::button(
                1209,
                Rect::new(x, yy + 8., 240., 38.),
                "View website downloads",
                true,
            ) {
                ui::open(&format!("{}/download", protocol::SITE));
            }
            yy += 65.;
        }
        yy - y + 30.
    }

    pub(super) fn search_results(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        ui::label(x, y, 32, w, &format!("Search: {}", self.query), t.fg);
        if self.query.chars().count() < 2 {
            ui::label(
                x,
                y + 60.,
                20,
                w,
                "Enter at least two characters to find players and games.",
                t.muted,
            );
            return 200.;
        }
        let key = format!(
            "search:{}:{}:{}",
            self.query, self.search_players_page, self.search_games_page
        );
        let data = self.data(
            &key,
            &format!(
                "/api/search?q={}&playersPage={}&gamesPage={}",
                encoded(&self.query),
                self.search_players_page,
                self.search_games_page
            ),
        );
        let cw = (w - 24.) / 2.;
        let gx = x + cw + 24.;
        ui::label(x, y + 64., 25, cw, "Players", t.fg);
        ui::label(gx, y + 64., 25, cw, "Games", t.fg);
        let players = rows(&data, "players");
        let games = rows(&data, "games");
        for (i, person) in players.iter().enumerate() {
            let yy = y + 108. + i as f32 * 88.;
            let r = Rect::new(x, yy, cw, 78.);
            ui::panel(r, t);
            self.portrait(person, Rect::new(x + 10., yy + 10., 58., 58.), false);
            ui::label(
                x + 82.,
                yy + 13.,
                21,
                cw - 94.,
                string(person, "username"),
                t.fg,
            );
            ui::label(
                x + 82.,
                yy + 43.,
                17,
                cw - 94.,
                &format!("{} friends", person["friends"].as_u64().unwrap_or(0)),
                t.muted,
            );
            if ui::hit(r) {
                self.navigate(Page::Profile(id(person)));
            }
        }
        for (i, game) in games.iter().enumerate() {
            let yy = y + 108. + i as f32 * 108.;
            let r = Rect::new(gx, yy, cw, 98.);
            ui::panel(r, t);
            let mut item = game.clone();
            item["gameId"] =
                json!(protocol::canonical_game_id(string(game, "key")).unwrap_or_default());
            self.game_image(&item, Rect::new(gx + 9., yy + 9., 80., 80.));
            ui::label(
                gx + 104.,
                yy + 10.,
                20,
                cw - 116.,
                string(game, "name"),
                t.fg,
            );
            ui::label(
                gx + 104.,
                yy + 43.,
                16,
                cw - 208.,
                &format!("{} visits", game["visits"].as_u64().unwrap_or(0)),
                t.muted,
            );
            if ui::button(
                1230 + i as i32,
                Rect::new(gx + cw - 96., yy + 55., 84., 31.),
                "Play",
                !self.play_busy,
            ) {
                self.commands.push(Command::Play(GameRequest {
                    game: canonical_game_key(&item),
                    server: None,
                }));
            } else if ui::hit(Rect::new(gx, yy, cw, 52.)) {
                self.navigate(Page::Game(canonical_game_key(&item)));
            }
        }
        if !data.is_null() && players.is_empty() {
            ui::label(x, y + 116., 19, cw, "No players found.", t.muted);
        }
        if !data.is_null() && games.is_empty() {
            ui::label(gx, y + 116., 19, cw, "No games found.", t.muted);
        }
        for (i, (total, page, count)) in [
            (
                data["playersTotal"].as_u64().unwrap_or(0),
                self.search_players_page,
                players.len(),
            ),
            (
                data["gamesTotal"].as_u64().unwrap_or(0),
                self.search_games_page,
                games.len(),
            ),
        ]
        .into_iter()
        .enumerate()
        {
            let xx = if i == 0 { x } else { gx };
            let yy = y + 125. + count.max(1) as f32 * if i == 0 { 88. } else { 108. };
            let before = ui::outline(
                1260 + i as i32 * 2,
                Rect::new(xx, yy, 100., 34.),
                "Previous",
                page > 1,
            );
            let after = ui::outline(
                1261 + i as i32 * 2,
                Rect::new(xx + 112., yy, 100., 34.),
                "Next",
                page as u64 * 24 < total,
            );
            if before || after {
                let next = if before {
                    page.saturating_sub(1).max(1)
                } else {
                    page + 1
                };
                if i == 0 {
                    self.search_players_page = next;
                } else {
                    self.search_games_page = next;
                }
                self.scroll = 0.;
            }
        }
        let height =
            (players.len().max(1) as f32 * 88.).max(games.len().max(1) as f32 * 108.) + 210.;
        self.resource_status(&key, Rect::new(x, y + height - 40., 120., 34.), t);
        height
    }

    fn fit_value(&self) -> Option<Value> {
        let mut object = serde_json::Map::new();
        for (name, default, min, max) in [
            ("position", 0., -4., 4.),
            ("rotation", 0., -180., 180.),
            ("scale", 1., 0.1, 4.),
        ] {
            let mut values = Vec::new();
            for axis in 0..3 {
                let s = self.form_value(&format!("create.{name}.{axis}"));
                let n = if s.is_empty() {
                    default
                } else {
                    s.parse::<f64>().ok()?
                };
                if !n.is_finite() || n < min || n > max {
                    return None;
                }
                values.push(n);
            }
            object.insert(name.into(), json!(values));
        }
        Some(Value::Object(object))
    }
    fn creation_file(&mut self, item: &Value) {
        let id = string(item, "id").to_owned();
        if !protocol::uuid(&id) {
            return;
        }
        self.form.insert("create.edit".into(), id.clone());
        self.form
            .insert("create.name".into(), string(item, "name").into());
        self.form.insert(
            "create.attach".into(),
            item["attach"].as_str().unwrap_or("body").into(),
        );
        for (key, default) in [("position", 0.), ("rotation", 0.), ("scale", 1.)] {
            for axis in 0..3 {
                self.form.insert(
                    format!("create.{key}.{axis}"),
                    item["fit"][key][axis]
                        .as_f64()
                        .unwrap_or(default)
                        .to_string(),
                );
            }
        }
        let path = self
            .settings_file
            .parent()
            .unwrap()
            .join("NativeAppearance")
            .join(format!("draft-{id}.glb"));
        let api = self.api.clone();
        let tx = self.tx.clone();
        let epoch = self.epoch;
        self.action_busy = true;
        std::thread::spawn(move || {
            let result = (|| -> anyhow::Result<Value> {
                let bytes = api.bytes(&format!("/api/create/items/{id}/file"), 2 * 1024 * 1024)?;
                anyhow::ensure!(crate::appearance::valid_glb(&bytes), "Invalid accessory.");
                std::fs::write(&path, bytes)?;
                Ok(json!({"file":path.to_string_lossy()}))
            })()
            .map_err(|e| e.to_string());
            let _ = tx.send(Response {
                epoch,
                key: "draft".into(),
                generation: 0,
                result,
                action: Some(Action {
                    refresh: vec![],
                    message: "Accessory loaded.".into(),
                    effect: Effect::DraftLoaded,
                }),
            });
        });
    }
    fn upload_creation(&mut self, kind: &str, fit: Value) {
        if self.action_busy {
            return;
        }
        let file = self.form_value("create.path");
        let name = self.form_value("create.name");
        let attach = self.form_value("create.attach");
        let artist = self.form_value("create.artist");
        if file.is_empty() || name.trim().is_empty() {
            self.error = "Choose a file and enter a name.".into();
            return;
        }
        let mime = match kind {
            "accessory" => "model/gltf-binary",
            "song" => "audio/mpeg",
            "face" if file.to_lowercase().ends_with(".webp") => "image/webp",
            _ => "image/png",
        }
        .to_owned();
        let path = format!(
            "/api/create/items?kind={}&name={}&attach={}&artist={}&fit={}",
            encoded(kind),
            encoded(name.trim()),
            encoded(&attach),
            encoded(&artist),
            encoded(&fit.to_string())
        );
        let api = self.api.clone();
        let tx = self.tx.clone();
        let epoch = self.epoch;
        let key = format!("creations:{kind}");
        let max = match kind {
            "song" => 10 * 1024 * 1024,
            "accessory" => 2 * 1024 * 1024,
            "face" => 256 * 1024,
            _ => 512 * 1024,
        };
        self.action_busy = true;
        self.error.clear();
        self.status = "Uploading…".into();
        std::thread::spawn(move || {
            let result = (|| -> anyhow::Result<Value> {
                let mut bytes = Vec::new();
                std::fs::File::open(file)?
                    .take(max + 1)
                    .read_to_end(&mut bytes)?;
                anyhow::ensure!(bytes.len() as u64 <= max, "The selected file is too large.");
                api.upload(&path, &mime, bytes)
            })()
            .map_err(|e| e.to_string());
            let _ = tx.send(Response {
                epoch,
                key: "upload".into(),
                generation: 0,
                result,
                action: Some(Action {
                    refresh: vec![key, "items".into(), "faces".into()],
                    message: "Creation uploaded.".into(),
                    effect: Effect::Refresh,
                }),
            });
        });
    }
    pub(super) fn create_page(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        ui::label(x, y, 32, w, "Create", t.fg);
        if self.user["canCreate"] != true {
            ui::label(
                x,
                y + 60.,
                20,
                w,
                "Your account does not have Create access.",
                t.muted,
            );
            return 180.;
        }
        let kinds = [
            ("accessory", "Accessories"),
            ("tshirt", "T-Shirts"),
            ("shirt", "Shirts"),
            ("pants", "Pants"),
            ("face", "Faces"),
            ("song", "Songs"),
        ];
        let kind = self
            .form
            .entry("create.kind".into())
            .or_insert_with(|| "accessory".into())
            .clone();
        for (i, (key, label)) in kinds.iter().enumerate() {
            let cw = (w - 25.) / 6.;
            if ui::outline(
                1270 + i as i32,
                Rect::new(x + i as f32 * (cw + 5.), y + 52., cw, 36.),
                label,
                true,
            ) {
                self.form.retain(|k, _| !k.starts_with("create."));
                self.form.insert("create.kind".into(), (*key).into());
                self.preview.draft = None;
            }
        }
        let rule = match kind.as_str() {
            "accessory" => {
                "GLB up to 2 MB and 25,000 triangles. Fit the accessory before uploading."
            }
            "shirt" | "pants" => "Classic 585 × 559 PNG template, up to 512 KB.",
            "tshirt" => "PNG up to 1024 × 1024 and 512 KB.",
            "face" => "Transparent PNG or WebP, up to 256 KB.",
            _ => "MP3 up to 10 MB. Published songs appear in the boombox song list.",
        };
        ui::label(x, y + 108., 18, w, rule, t.muted);
        ui::label(x, y + 153., 18, w, "Name", t.fg);
        self.form_field("create.name", 1280, Rect::new(x, y + 181., w, 38.), 50);
        ui::label(x, y + 237., 18, w, "File", t.fg);
        self.form_field(
            "create.path",
            1281,
            Rect::new(x, y + 265., w - 156., 38.),
            2048,
        );
        if ui::button(
            1282,
            Rect::new(x + w - 142., y + 265., 142., 38.),
            "Choose file",
            !self.action_busy,
        ) {
            if let Some(file) = ui::pick_file() {
                self.form
                    .insert("create.path".into(), file.to_string_lossy().into());
                self.form.remove("create.edit");
            }
        }
        let path = self.form_value("create.path");
        if self.form_value("create.validated") != path {
            self.form.insert("create.validated".into(), path.clone());
            self.form.remove("create.preview");
            self.form.remove("create.valid");
            if !path.is_empty() {
                let result = (|| -> anyhow::Result<()> {
                    let mut bytes = Vec::new();
                    std::fs::File::open(&path)?
                        .take(10 * 1024 * 1024 + 1)
                        .read_to_end(&mut bytes)?;
                    anyhow::ensure!(bytes.len() <= 10 * 1024 * 1024, "The file is too large.");
                    if kind == "accessory" {
                        anyhow::ensure!(
                            crate::appearance::valid_glb(&bytes),
                            "Choose a self-contained GLB file."
                        );
                    } else if kind != "song" {
                        let mut reader = image::ImageReader::new(std::io::Cursor::new(&bytes))
                            .with_guessed_format()?;
                        let mut limits = image::Limits::default();
                        limits.max_image_width = Some(2048);
                        limits.max_image_height = Some(2048);
                        limits.max_alloc = Some(64 * 1024 * 1024);
                        reader.limits(limits);
                        let decoded = reader.decode()?;
                        let target = self
                            .settings_file
                            .parent()
                            .unwrap()
                            .join("NativeCache/create-preview.png");
                        decoded.save_with_format(&target, image::ImageFormat::Png)?;
                        self.form
                            .insert("create.preview".into(), target.to_string_lossy().into());
                    }
                    Ok(())
                })();
                match result {
                    Ok(()) => {
                        self.form.insert("create.valid".into(), "true".into());
                    }
                    Err(e) => self.error = e.to_string(),
                }
            }
        }
        let mut yy = y + 333.;
        let fit = self.fit_value();
        if kind == "accessory" {
            let attach = self
                .form
                .entry("create.attach".into())
                .or_insert_with(|| "body".into())
                .clone();
            ui::label(x, yy, 20, w, "Attachment", t.fg);
            yy += 32.;
            for (i, (key, label)) in [
                ("head", "Head"),
                ("body", "Body"),
                ("rightarm", "Right Arm"),
                ("leftarm", "Left Arm"),
                ("rightleg", "Right Leg"),
                ("leftleg", "Left Leg"),
            ]
            .iter()
            .enumerate()
            {
                let cw = (w - 25.) / 6.;
                if ui::outline(
                    1290 + i as i32,
                    Rect::new(x + i as f32 * (cw + 5.), yy, cw, 34.),
                    label,
                    true,
                ) {
                    self.form.insert("create.attach".into(), (*key).into());
                }
            }
            yy += 58.;
            let fw = (w - 300.).max(300.);
            for (row, label) in ["position", "rotation", "scale"].iter().enumerate() {
                ui::label(x, yy, 18, fw, label, t.fg);
                for axis in 0..3 {
                    let field = format!("create.{label}.{axis}");
                    self.form
                        .entry(field.clone())
                        .or_insert_with(|| if *label == "scale" { "1" } else { "0" }.into());
                    self.form_field(
                        &field,
                        1310 + (row * 3 + axis) as i32,
                        Rect::new(x + axis as f32 * (fw / 3.), yy + 29., fw / 3. - 8., 36.),
                        16,
                    );
                }
                yy += 90.;
            }
            if self.form_value("create.valid") == "true" {
                if let Some(fit) = fit.clone() {
                    let attachment = match attach.as_str() {
                        "head" => 0,
                        "rightarm" => 2,
                        "leftarm" => 3,
                        "rightleg" => 4,
                        "leftleg" => 5,
                        _ => 1,
                    };
                    self.preview.draft = Some(Appearance {
                        accessories: vec![Accessory {
                            file: PathBuf::from(&path),
                            builtin: String::new(),
                            attach: attachment,
                            fit,
                        }],
                        ..Appearance::default()
                    });
                    let colors = json!({"head":"#f5cd30","torso":"#0d69ac","rightarm":"#f5cd30","leftarm":"#f5cd30","rightleg":"#4b974b","leftleg":"#4b974b"});
                    let r = Rect::new(x + w - 270., yy - 270., 270., 270.);
                    ui::panel(r, t);
                    if let Err(e) = self.preview.draw(
                        &self.assets,
                        &mut self.appearances,
                        &self.user,
                        &colors,
                        "Smile",
                        self.revision,
                        r,
                        t,
                        &self.frame,
                    ) {
                        self.error = e.to_string();
                    }
                }
            }
        } else if kind == "song" {
            ui::label(x, yy, 18, w, "Artist", t.fg);
            self.form_field("create.artist", 1330, Rect::new(x, yy + 30., w, 38.), 80);
            yy += 90.;
        } else {
            let preview = self.form_value("create.preview");
            if !preview.is_empty() {
                ui::panel(Rect::new(x, yy, 260., 260.), t);
                ui::image(
                    &PathBuf::from(preview),
                    Rect::new(x + 8., yy + 8., 244., 244.),
                    0xffffffff,
                    false,
                );
                yy += 280.;
            }
        }
        let edit = self.form_value("create.edit");
        if ui::button(
            1340,
            Rect::new(x, yy, 190., 40.),
            if edit.is_empty() {
                "Upload"
            } else {
                "Save changes"
            },
            !self.action_busy && self.form_value("create.valid") == "true",
        ) {
            if let Some(fit) = fit {
                if !edit.is_empty() {
                    let key = format!("creations:{kind}");
                    self.mutate(Method::PATCH,"creation-edit",&format!("/api/create/items/{edit}"),json!({"name":self.form_value("create.name"),"attach":self.form_value("create.attach"),"fit":fit}),&[&key,"items"],"Creation saved.",Effect::None);
                } else {
                    self.upload_creation(&kind, fit);
                }
            } else {
                self.error = "Check the accessory fit values.".into();
            }
        }
        yy += 74.;
        ui::label(x, yy, 25, w, "My creations", t.fg);
        yy += 46.;
        let key = format!("creations:{kind}");
        let data = self.data(&key, &format!("/api/create/items?kind={kind}"));
        for (i, item) in rows(&data, "items").iter().enumerate() {
            ui::panel(Rect::new(x, yy, w, 84.), t);
            ui::label(x + 14., yy + 12., 21, w - 260., string(item, "name"), t.fg);
            ui::label(
                x + 14.,
                yy + 44.,
                16,
                w - 260.,
                &format!(
                    "{} sales{}",
                    item["totalSales"].as_u64().unwrap_or(0),
                    if item["removed"] == true {
                        " · Removed by moderators"
                    } else {
                        ""
                    }
                ),
                t.muted,
            );
            if kind == "accessory"
                && ui::outline(
                    1350 + i as i32,
                    Rect::new(x + w - 236., yy + 22., 100., 36.),
                    "Edit fit",
                    !self.action_busy,
                )
            {
                self.creation_file(item);
                self.scroll = 0.;
            }
            if ui::outline(
                1380 + i as i32,
                Rect::new(x + w - 122., yy + 22., 108., 36.),
                "Delete",
                !self.action_busy,
            ) {
                let path = match kind.as_str() {
                    "face" => format!("/api/create/faces/{}", string(item, "id")),
                    "song" => format!("/api/create/songs/{}", string(item, "id")),
                    _ => format!("/api/create/items/{}", string(item, "id")),
                };
                self.confirmation = Some(Confirm {
                    method: Method::DELETE,
                    title: "Delete creation".into(),
                    message: format!("Delete {}?", string(item, "name")),
                    path,
                    body: Value::Null,
                    refresh: vec![key.clone(), "items".into(), "faces".into()],
                });
            }
            yy += 98.;
        }
        self.resource_status(&key, Rect::new(x, yy, 120., 34.), t);
        yy - y + 65.
    }

    pub(super) fn admin_page(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        ui::label(x, y, 32, w, "Admin", t.fg);
        let me = self.data("admin:me", "/api/admin/me");
        if me.is_null() {
            self.resource_status("admin:me", Rect::new(x, y + 65., 140., 38.), t);
            return 220.;
        }
        let owner = me["owner"] == true;
        let permissions = rows(&me, "permissions");
        let can = |action: &str| permissions.iter().any(|v| v == action);
        let mut tabs = vec!["Overview", "Accounts", "Bans"];
        if owner {
            tabs.push("Staff");
            tabs.push("Signups");
        }
        if can("history") {
            tabs.push("History");
        }
        for (i, name) in tabs.iter().enumerate() {
            if ui::outline(
                1450 + i as i32,
                Rect::new(x + i as f32 * 122., y + 52., 112., 36.),
                name,
                true,
            ) {
                self.tab = i as u8;
            }
        }
        let tab = tabs.get(self.tab as usize).copied().unwrap_or("Overview");
        let mut yy = y + 116.;
        if ui::outline(
            1460,
            Rect::new(x + w - 120., yy - 8., 120., 34.),
            "Refresh",
            true,
        ) {
            let keys = self
                .resources
                .keys()
                .filter(|k| k.starts_with("admin:"))
                .cloned()
                .collect::<Vec<_>>();
            for key in keys {
                self.invalidate(&key);
            }
        }
        match tab {
            "Overview" => {
                let summary = self.data("admin:summary", "/api/admin/summary");
                for (i, (field, label)) in [
                    ("totalUsers", "Registered accounts"),
                    ("activeBans", "Active bans"),
                    ("actionsToday", "Actions today"),
                ]
                .iter()
                .enumerate()
                {
                    let cw = (w - 32.) / 3.;
                    let xx = x + i as f32 * (cw + 16.);
                    ui::panel(Rect::new(xx, yy + 52., cw, 112.), t);
                    ui::label(xx + 16., yy + 68., 18, cw - 32., label, t.muted);
                    ui::label(
                        xx + 16.,
                        yy + 103.,
                        34,
                        cw - 32.,
                        &summary[*field]
                            .as_u64()
                            .map(|n| n.to_string())
                            .unwrap_or_else(|| "—".into()),
                        t.fg,
                    );
                }
                self.resource_status("admin:summary", Rect::new(x, yy + 200., 120., 34.), t);
                yy += 270.;
            }
            "Accounts" => {
                self.form_field(
                    "admin.search",
                    1461,
                    Rect::new(x, yy + 46., w - 150., 38.),
                    20,
                );
                if ui::button(
                    1462,
                    Rect::new(x + w - 136., yy + 46., 136., 38.),
                    "Find player",
                    true,
                ) {
                    let q = self.form_value("admin.search");
                    self.form.insert("admin.query".into(), q);
                }
                let q = self.form_value("admin.query");
                if !q.is_empty() {
                    let key = format!("admin:user:{q}");
                    let data = self.data(&key, &format!("/api/admin/users?q={}", encoded(&q)));
                    let target = &data["user"];
                    yy += 116.;
                    if !target.is_null() {
                        ui::label(
                            x,
                            yy,
                            25,
                            w,
                            &format!("{} · Player {}", string(target, "username"), id(target)),
                            t.fg,
                        );
                        yy += 44.;
                        if !target["ban"].is_null() {
                            ui::label(
                                x,
                                yy,
                                19,
                                w,
                                &format!("Banned: {}", string(&target["ban"], "reason")),
                                0xc4281cff,
                            );
                            yy += 40.;
                        }
                        ui::label(x, yy, 18, w, "Reason", t.fg);
                        self.form_field("admin.reason", 1463, Rect::new(x, yy + 28., w, 38.), 160);
                        yy += 86.;
                        let durations = [
                            (3600, "1 hour"),
                            (86400, "1 day"),
                            (604800, "7 days"),
                            (2592000, "30 days"),
                            (0, "Permanent"),
                        ];
                        for (i, (seconds, label)) in durations.iter().enumerate() {
                            let cw = (w - 24.) / 5.;
                            if ui::outline(
                                1465 + i as i32,
                                Rect::new(x + i as f32 * (cw + 6.), yy, cw, 34.),
                                label,
                                true,
                            ) {
                                self.form
                                    .insert("admin.duration".into(), seconds.to_string());
                            }
                        }
                        yy += 56.;
                        ui::label(
                            x,
                            yy,
                            17,
                            w,
                            &format!(
                                "Selected duration: {} seconds",
                                self.form_value("admin.duration")
                                    .parse::<u64>()
                                    .unwrap_or(86400)
                            ),
                            t.muted,
                        );
                        yy += 34.;
                        for (i, action) in ["ban", "unban", "kick"].iter().enumerate() {
                            if can(action)
                                && ui::button(
                                    1475 + i as i32,
                                    Rect::new(x + i as f32 * 152., yy, 140., 38.),
                                    action,
                                    !self.action_busy,
                                )
                            {
                                self.confirmation = Some(Confirm {
                                    method: Method::POST,
                                    title: format!("Confirm {action}"),
                                    message: format!("{} {}?", action, string(target, "username")),
                                    path: "/api/admin/action".into(),
                                    body: json!({"action":action,"playerId":id(target),"reason":self.form_value("admin.reason"),"duration":self.form_value("admin.duration").parse::<u64>().unwrap_or(86400)}),
                                    refresh: vec![
                                        key.clone(),
                                        "admin:bans".into(),
                                        "admin:summary".into(),
                                        "admin:history".into(),
                                    ],
                                });
                            }
                        }
                        yy += 78.;
                        if owner {
                            ui::label(x, yy, 22, w, "Administrator permissions", t.fg);
                            yy += 40.;
                            for (i, permission) in
                                ["ban", "unban", "kick", "history", "faces", "creations"]
                                    .iter()
                                    .enumerate()
                            {
                                let field = format!("admin.permission.{}.{permission}", id(target));
                                let initial = rows(target, "permissions")
                                    .iter()
                                    .any(|p| p.as_str() == Some(*permission));
                                let enabled = self
                                    .form
                                    .entry(field.clone())
                                    .or_insert_with(|| initial.to_string())
                                    .clone()
                                    == "true";
                                if ui::outline(
                                    1490 + i as i32,
                                    Rect::new(
                                        x + (i % 3) as f32 * 170.,
                                        yy + (i / 3) as f32 * 46.,
                                        158.,
                                        36.,
                                    ),
                                    &format!("[{}] {permission}", if enabled { "x" } else { " " }),
                                    true,
                                ) {
                                    self.form.insert(field, (!enabled).to_string());
                                }
                            }
                            yy += 104.;
                            if ui::button(
                                1500,
                                Rect::new(x, yy, 220., 38.),
                                "Save permissions",
                                !self.action_busy,
                            ) {
                                let granted =
                                    ["ban", "unban", "kick", "history", "faces", "creations"]
                                        .into_iter()
                                        .filter(|p| {
                                            self.form_value(&format!(
                                                "admin.permission.{}.{p}",
                                                id(target)
                                            )) == "true"
                                        })
                                        .collect::<Vec<_>>();
                                self.confirmation = Some(Confirm {
                                    method: Method::POST,
                                    title: "Change administrator access".into(),
                                    message: format!(
                                        "Change permissions for {}?",
                                        string(target, "username")
                                    ),
                                    path: "/api/admin/action".into(),
                                    body: json!({"action":"permissions","playerId":id(target),"permissions":granted}),
                                    refresh: vec![key.clone(), "admin:staff".into()],
                                });
                            }
                            yy += 60.;
                        }
                    }
                    self.resource_status(&key, Rect::new(x, yy, 120., 34.), t);
                }
            }
            "Bans" | "Staff" => {
                let (key, path, list) = if tab == "Bans" {
                    ("admin:bans", "/api/admin/bans", "users")
                } else {
                    ("admin:staff", "/api/admin/staff", "staff")
                };
                let data = self.data(key, path);
                yy += 50.;
                for user in rows(&data, list) {
                    ui::panel(Rect::new(x, yy, w, 82.), t);
                    ui::label(
                        x + 14.,
                        yy + 12.,
                        21,
                        w - 28.,
                        string(&user, "username"),
                        t.fg,
                    );
                    let description = if tab == "Bans" {
                        string(&user["ban"], "reason").to_owned()
                    } else {
                        rows(&user, "permissions")
                            .iter()
                            .filter_map(Value::as_str)
                            .collect::<Vec<_>>()
                            .join(", ")
                    };
                    ui::label(x + 14., yy + 45., 17, w - 28., &description, t.muted);
                    if ui::hit(Rect::new(x, yy, w, 82.)) {
                        self.form
                            .insert("admin.query".into(), id(&user).to_string());
                        self.form
                            .insert("admin.search".into(), id(&user).to_string());
                        self.tab = 1;
                    }
                    yy += 96.;
                }
                self.resource_status(key, Rect::new(x, yy, 120., 34.), t);
            }
            "Signups" => {
                let data = self.data("admin:signups", "/api/admin/signups");
                ui::label(
                    x,
                    yy + 50.,
                    23,
                    w,
                    if data.is_null() {
                        "Loading signup settings…"
                    } else if data["enabled"] == true {
                        "Signups are open."
                    } else {
                        "Signups are closed."
                    },
                    t.fg,
                );
                if ui::button(
                    1510,
                    Rect::new(x, yy + 102., 220., 38.),
                    if data["enabled"] == true {
                        "Close signups"
                    } else {
                        "Open signups"
                    },
                    !data.is_null() && !self.action_busy,
                ) {
                    self.confirmation = Some(Confirm {
                        method: Method::POST,
                        title: "Change signups".into(),
                        message: "Apply this signup setting to the website and app?".into(),
                        path: "/api/admin/signups".into(),
                        body: json!({"enabled":data["enabled"]!=true,"revision":data["revision"]}),
                        refresh: vec!["admin:signups".into()],
                    });
                }
                self.resource_status("admin:signups", Rect::new(x, yy + 170., 120., 34.), t);
                yy += 230.;
            }
            _ => {
                let data = self.data("admin:history", "/api/admin/history");
                yy += 48.;
                for row in rows(&data, "records") {
                    ui::panel(Rect::new(x, yy, w, 90.), t);
                    ui::label(
                        x + 14.,
                        yy + 12.,
                        20,
                        w - 28.,
                        &format!(
                            "{} · {} → {}",
                            string(&row, "action"),
                            string(&row, "actorName"),
                            string(&row, "targetName")
                        ),
                        t.fg,
                    );
                    ui::label(
                        x + 14.,
                        yy + 44.,
                        17,
                        w - 28.,
                        string(&row, "reason"),
                        t.muted,
                    );
                    yy += 104.;
                }
                self.resource_status("admin:history", Rect::new(x, yy, 120., 34.), t);
            }
        }
        yy - y + 80.
    }
}

impl Lobby {
    pub(super) fn chat_panel(&mut self, f: &Frame, t: Theme) {
        let w = f.width as f32;
        let h = f.height as f32;
        let social = self.data("social", "/api/social");
        let friends = rows(&social, "friends");
        let unread: u64 = friends
            .iter()
            .filter_map(|p| p["unreadCount"].as_u64())
            .sum();
        let toggle = Rect::new(w - 276., h - 34., 260., 34.);
        if ui::button(
            1600,
            toggle,
            &if unread > 0 {
                format!("Chat ({})", unread.min(99))
            } else {
                "Chat".into()
            },
            true,
        ) {
            self.chat_dock = !self.chat_dock;
        }
        if !self.chat_dock {
            return;
        }
        let r = Rect::new(w - 384., h - 456., 368., 412.);
        ui::panel(r, t);
        ui::fill(Rect::new(r.x, r.y, r.w, 42.), 0x0074bdff);
        let friend = friends
            .iter()
            .find(|p| id(&p["player"]) == self.chat_dock_person);
        let title = friend
            .map(|p| string(&p["player"], "username"))
            .unwrap_or("Chat");
        ui::label(r.x + 14., r.y + 11., 21, r.w - 90., title, 0xffffffff);
        if ui::hit(Rect::new(r.x + r.w - 42., r.y, 42., 42.)) {
            self.chat_dock = false;
            return;
        }
        ui::label(r.x + r.w - 31., r.y + 10., 21, 28., "–", 0xffffffff);
        if self.chat_dock_person == 0 {
            let total = friends.len() as f32 * 70.;
            let view = r.h - 56.;
            if r.contains(f.mx, f.my) {
                self.chat_dock_scroll =
                    (self.chat_dock_scroll - f.wheel * 35.).clamp(0., (total - view).max(0.));
            }
            ui::clip(Rect::new(r.x + 1., r.y + 44., r.w - 2., view));
            for (i, row) in friends.iter().enumerate() {
                let yy = r.y + 48. + i as f32 * 70. - self.chat_dock_scroll;
                let p = &row["player"];
                self.portrait(p, Rect::new(r.x + 12., yy + 6., 50., 50.), false);
                ui::label(
                    r.x + 76.,
                    yy + 10.,
                    20,
                    r.w - 100.,
                    string(p, "username"),
                    t.fg,
                );
                let count = row["unreadCount"].as_u64().unwrap_or(0);
                ui::label(
                    r.x + 76.,
                    yy + 38.,
                    16,
                    r.w - 100.,
                    &if count > 0 {
                        format!("{count} unread")
                    } else {
                        string(row, "state").into()
                    },
                    t.muted,
                );
                if ui::hit(Rect::new(r.x + 1., yy, r.w - 2., 66.)) {
                    self.chat_dock_person = id(p);
                    self.chat_sequence = 0;
                    self.chat_dock_scroll = 0.;
                    ui::focus(0);
                }
            }
            if friends.is_empty() {
                ui::label(
                    r.x + 16.,
                    r.y + 64.,
                    19,
                    r.w - 32.,
                    "Add a friend to start a conversation.",
                    t.muted,
                );
            }
            ui::unclip();
            return;
        }
        if ui::link(1601, Rect::new(r.x + 8., r.y + 46., 110., 29.), "Friends") {
            self.chat_dock_person = 0;
            self.chat_dock_scroll = 0.;
            return;
        }
        let person = self.chat_dock_person;
        let key = format!("chat:{person}");
        if self.chat_at.elapsed() > Duration::from_secs(3) {
            self.chat_at = Instant::now();
            self.invalidate(&key);
        }
        let data = self.data(&key, &format!("/api/chat?playerId={person}"));
        let messages = rows(&data, "messages");
        let area = Rect::new(r.x + 10., r.y + 80., r.w - 20., r.h - 144.);
        let width = area.w - 24.;
        let heights = messages
            .iter()
            .map(|m| ui::text_height(17., width - 20., string(m, "text")) + 18.)
            .collect::<Vec<_>>();
        let total = heights.iter().sum::<f32>() + messages.len() as f32 * 8.;
        if area.contains(f.mx, f.my) {
            self.chat_dock_scroll =
                (self.chat_dock_scroll + f.wheel * 35.).clamp(0., (total - area.h).max(0.));
        }
        let mut yy = area.y + area.h - total + self.chat_dock_scroll;
        ui::clip(area);
        for (message, height) in messages.iter().zip(heights) {
            let own = message["senderId"] == id(&self.user);
            let xx = area.x + if own { 24. } else { 0. };
            if yy + height >= area.y && yy < area.y + area.h {
                ui::fill(
                    Rect::new(xx, yy, width, height),
                    if own {
                        if self.dark { 0x18456bff } else { 0xddeefdff }
                    } else {
                        t.hover
                    },
                );
                ui::label(
                    xx + 10.,
                    yy + 8.,
                    17,
                    width - 20.,
                    string(message, "text"),
                    t.fg,
                );
            }
            yy += height + 8.;
        }
        ui::unclip();
        if let Some(newest) = messages.last().and_then(|m| m["sequence"].as_u64()) {
            if newest > self.chat_sequence && !self.action_busy {
                self.chat_sequence = newest;
                self.post(
                    "chat-read",
                    "/api/chat/read",
                    json!({"playerId":person,"sequence":newest}),
                    &["social"],
                    "",
                    Effect::None,
                );
            }
        }
        let active = ui::field(
            1602,
            Rect::new(r.x + 10., r.y + r.h - 52., r.w - 96., 38.),
            &mut self.chat_draft,
            0,
            500,
        );
        if ui::button(
            1603,
            Rect::new(r.x + r.w - 78., r.y + r.h - 52., 68., 38.),
            "Send",
            !self.action_busy && !self.chat_draft.trim().is_empty(),
        ) || (active
            && f.pressed & (1 << 2) != 0
            && !self.action_busy
            && !self.chat_draft.trim().is_empty())
        {
            self.post("message","/api/chat/send",json!({"playerId":person,"text":self.chat_draft,"clientId":uuid::Uuid::new_v4().to_string()}),&["social"],"",Effect::ChatSent(person));
            self.chat_dock_scroll = 0.;
        }
        self.resource_status(&key, Rect::new(r.x + 130., r.y + 46., 120., 29.), t);
    }
}
