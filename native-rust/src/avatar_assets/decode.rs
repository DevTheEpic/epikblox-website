use anyhow::{Context, Result, ensure};
use glam::{Mat3, Mat4, Vec3};
use image::{RgbaImage, imageops};
use std::{collections::HashMap, io::Cursor, path::Path};

use super::Kind;

const MAX_PIXELS: u32 = 2048;
const MODEL_BUDGET: usize = 48 * 1024 * 1024;
const VERTICES_PER_UPLOAD: usize = 12288;

pub(super) struct Pixels {
    pub width: u32,
    pub height: u32,
    pub levels: i32,
    pub bytes: Vec<u8>,
}
impl Pixels {
    fn from_image(mut image: RgbaImage, mipmaps: bool) -> Self {
        let (width, height) = image.dimensions();
        let mut bytes = image.as_raw().clone();
        let mut levels = 1;
        while mipmaps && (image.width() > 1 || image.height() > 1) {
            image = imageops::resize(
                &image,
                (image.width() / 2).max(1),
                (image.height() / 2).max(1),
                imageops::FilterType::Triangle,
            );
            bytes.extend_from_slice(image.as_raw());
            levels += 1;
        }
        Self {
            width,
            height,
            bytes,
            levels,
        }
    }
}
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub(super) struct Vertex {
    p: [f32; 3],
    normal: [f32; 3],
    uv: [f32; 2],
    uv2: [f32; 2],
    tangent: [f32; 4],
    color: [u8; 4],
}
pub(super) struct Mesh {
    pub material: usize,
    pub flags: i32,
    pub vertices: Vec<Vertex>,
}
#[repr(C)]
pub(super) struct Material {
    color: [u8; 4],
    emission: [u8; 4],
    metallic: f32,
    roughness: f32,
    maps: [i32; 6],
}
impl Default for Material {
    fn default() -> Self {
        Self {
            color: [255; 4],
            emission: [0, 0, 0, 255],
            metallic: 0.,
            roughness: 1.,
            maps: [-1; 6],
        }
    }
}
pub(super) struct CpuModel {
    pub meshes: Vec<Mesh>,
    pub images: Vec<Pixels>,
    pub materials: Vec<Material>,
    pub bounds: [f32; 6],
    pub bytes: usize,
}
pub(super) enum Decoded {
    Image(Pixels),
    Model(CpuModel),
}
impl Decoded {
    pub fn bytes(&self) -> usize {
        match self {
            Self::Image(i) => i.bytes.len(),
            Self::Model(m) => m.bytes,
        }
    }
}
fn decode_image(bytes: &[u8], limit: u32) -> Result<RgbaImage> {
    let mut reader = image::ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(limit);
    limits.max_image_height = Some(limit);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    Ok(reader.decode()?.to_rgba8())
}
pub(super) fn guides(root: &Path) -> Vec<RgbaImage> {
    ["shirt-template.png", "classic-shirt-template.png"]
        .into_iter()
        .filter_map(|file| decode_image(&std::fs::read(root.join(file)).ok()?, MAX_PIXELS).ok())
        .filter(|img| img.dimensions() == (585, 559))
        .collect()
}
fn guide_match(a: &image::Rgba<u8>, b: &image::Rgba<u8>) -> bool {
    a[3] != 0 && b[3] != 0 && (0..3).all(|i| a[i].abs_diff(b[i]) <= 3)
}
pub(super) fn load(path: &Path, kind: Kind, guides: &[RgbaImage]) -> Result<Decoded> {
    let mut input = std::io::Read::take(std::fs::File::open(path)?, 8 * 1024 * 1024 + 1);
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut input, &mut bytes)?;
    ensure!(
        bytes.len() <= 8 * 1024 * 1024,
        "Avatar file exceeds size limit."
    );
    if kind == Kind::Model {
        return Ok(Decoded::Model(decode_model(&bytes)?));
    }
    let logo = path.file_name().is_some_and(|s| s == "avatar-logo.png");
    let mut image = decode_image(&bytes, if logo { 4096 } else { MAX_PIXELS })?;
    if logo && image.width() > 1024 {
        image = imageops::resize(
            &image,
            1024,
            (image.height() * 1024 / image.width()).max(1),
            imageops::FilterType::CatmullRom,
        );
    }
    if kind == Kind::Clothing && image.dimensions() == (585, 559) {
        for guide in guides {
            if image
                .pixels()
                .zip(guide.pixels())
                .filter(|(a, b)| guide_match(a, b))
                .take(32)
                .count()
                == 32
            {
                for (pixel, g) in image.pixels_mut().zip(guide.pixels()) {
                    if guide_match(pixel, g) {
                        pixel[3] = 0;
                    }
                }
            }
        }
    }
    Ok(Decoded::Image(Pixels::from_image(image, true)))
}
fn rgba(a: [f32; 4]) -> [u8; 4] {
    a.map(|v| (255. * v.clamp(0., 1.)) as u8)
}

fn embedded_uri(uri: &str) -> Result<Vec<u8>> {
    use base64::Engine as _;
    let (header, data) = uri.split_once(',').context("Invalid embedded data.")?;
    ensure!(
        matches!(
            header,
            "data:image/png;base64"
                | "data:image/jpeg;base64"
                | "data:application/octet-stream;base64"
                | "data:application/gltf-buffer;base64"
        ),
        "External model reference."
    );
    Ok(base64::engine::general_purpose::STANDARD.decode(data)?)
}
fn spend(total: &mut usize, n: usize) -> Result<()> {
    *total = total.checked_add(n).context("Model size overflow.")?;
    ensure!(*total <= MODEL_BUDGET, "Expanded model exceeds size limit.");
    Ok(())
}
// cgltf in the previous importer also accepted quantized integer POSITION and
// NORMAL channels. Read normalized/unnormalized values and sparse accessors.
fn floats<const N: usize>(a: gltf::Accessor<'_>, buffers: &[Vec<u8>]) -> Result<Vec<[f32; N]>>
where
    [i8; N]: gltf::accessor::Item,
    [u8; N]: gltf::accessor::Item,
    [i16; N]: gltf::accessor::Item,
    [u16; N]: gltf::accessor::Item,
    [f32; N]: gltf::accessor::Item,
{
    use gltf::accessor::{DataType, Iter};
    ensure!(
        a.dimensions().multiplicity() == N && a.count() <= 500000,
        "Invalid attribute dimensions."
    );
    let data = |buffer: gltf::Buffer<'_>| buffers.get(buffer.index()).map(Vec::as_slice);
    let normalized = a.normalized();
    macro_rules! read {
        ($ty:ty,$div:expr) => {{
            let iter = Iter::<[$ty; N]>::new(a, data).context("Invalid model attribute.")?;
            iter.map(|v| {
                v.map(|x| {
                    if normalized {
                        (x as f32 / $div).max(-1.)
                    } else {
                        x as f32
                    }
                })
            })
            .collect()
        }};
    }
    Ok(match a.data_type() {
        DataType::F32 => Iter::<[f32; N]>::new(a, data)
            .context("Invalid float attribute.")?
            .collect(),
        DataType::I8 => read!(i8, 127.),
        DataType::U8 => read!(u8, 255.),
        DataType::I16 => read!(i16, 32767.),
        DataType::U16 => read!(u16, 65535.),
        _ => anyhow::bail!("Invalid model attribute type."),
    })
}
fn decode_model(bytes: &[u8]) -> Result<CpuModel> {
    use gltf::{buffer::Source as BufferSource, image::Source as ImageSource, mesh::Semantic};
    ensure!(
        crate::appearance::valid_glb(bytes),
        "Invalid accessory GLB."
    );
    let file = match gltf::Gltf::from_slice(bytes) {
        Ok(file) => file,
        Err(gltf::Error::Validation(errors)) => {
            // The earlier raylib importer reads quantized vertices, ignores
            // extended material properties and calculates bounds from the
            // geometry. Retain those cases without ignoring invalid indices.
            let file = gltf::Gltf::from_slice_without_validation(bytes)?;
            let legacy_extensions = file.extensions_required().all(|key| {
                key.starts_with("KHR_materials_")
                    || matches!(key, "KHR_mesh_quantization" | "KHR_texture_transform")
            });
            ensure!(
                errors.iter().all(|(path, error)| {
                    let path = path.to_string();
                    match error {
                        gltf::json::validation::Error::Missing => {
                            path.ends_with(".min") || path.ends_with(".max")
                        }
                        gltf::json::validation::Error::Unsupported => {
                            legacy_extensions && path.starts_with("extensionsRequired")
                        }
                        _ => false,
                    }
                }),
                "Invalid model reference or required extension."
            );
            file
        }
        Err(error) => return Err(error.into()),
    };
    let doc = file.document;
    ensure!(
        doc.nodes().len() <= 4096 && doc.materials().len() <= 256,
        "Too many model nodes or materials."
    );
    let mut blob = file.blob;
    let mut buffers = Vec::new();
    for b in doc.buffers() {
        let data = match b.source() {
            BufferSource::Bin => blob.take().context("Missing GLB buffer.")?,
            BufferSource::Uri(s) => embedded_uri(s)?,
        };
        ensure!(b.length() <= data.len(), "Invalid buffer extent.");
        buffers.push(data);
    }
    for v in doc.views() {
        let end = v
            .offset()
            .checked_add(v.length())
            .context("Invalid buffer extent.")?;
        ensure!(
            end <= buffers[v.buffer().index()].len(),
            "Invalid buffer view."
        );
    }
    let mut total = 0usize;
    let mut textures = Vec::new();
    let mut by_image = HashMap::new();
    let mut image_index = |i: gltf::Image<'_>, channel: Option<usize>| -> Result<i32> {
        if let Some(&id) = by_image.get(&(i.index(), channel)) {
            return Ok(id);
        }
        let embedded;
        let raw = match i.source() {
            ImageSource::View { view, .. } => {
                &buffers[view.buffer().index()][view.offset()..view.offset() + view.length()]
            }
            ImageSource::Uri { uri, .. } => {
                embedded = embedded_uri(uri)?;
                &embedded[..]
            }
        };
        let mut pixels = decode_image(raw, 4096)?;
        if u64::from(pixels.width()) * u64::from(pixels.height()) > u64::from(MAX_PIXELS).pow(2) {
            let size = image::DynamicImage::ImageRgba8(pixels).resize(
                MAX_PIXELS,
                MAX_PIXELS,
                imageops::FilterType::Triangle,
            );
            pixels = size.to_rgba8();
        }
        spend(&mut total, pixels.as_raw().len())?;
        if let Some(c) = channel {
            for p in pixels.pixels_mut() {
                *p = image::Rgba([p[c], p[c], p[c], 255]);
            }
        }
        let id = textures.len() as i32;
        textures.push(Pixels::from_image(pixels, false));
        by_image.insert((i.index(), channel), id);
        Ok(id)
    };
    let mut materials = vec![Material::default()];
    for m in doc.materials() {
        let p = m.pbr_metallic_roughness();
        let emission = m.emissive_factor();
        let mut mat = Material {
            color: rgba(p.base_color_factor()),
            emission: rgba([emission[0], emission[1], emission[2], 1.]),
            metallic: p.metallic_factor(),
            roughness: p.roughness_factor(),
            ..Material::default()
        };
        if let Some(t) = p.base_color_texture() {
            mat.maps[0] = image_index(t.texture().source(), None)?;
        }
        if let Some(t) = p.metallic_roughness_texture() {
            mat.maps[1] = image_index(t.texture().source(), Some(2))?;
            mat.maps[3] = image_index(t.texture().source(), Some(1))?;
        }
        if let Some(t) = m.normal_texture() {
            mat.maps[2] = image_index(t.texture().source(), None)?;
        }
        if let Some(t) = m.occlusion_texture() {
            mat.maps[4] = image_index(t.texture().source(), None)?;
        }
        if let Some(t) = m.emissive_texture() {
            mat.maps[5] = image_index(t.texture().source(), None)?;
        }
        materials.push(mat);
    }
    let mut parent = vec![None; doc.nodes().len()];
    let mut local = Vec::new();
    for n in doc.nodes() {
        local.push(Mat4::from_cols_array_2d(&n.transform().matrix()));
        for c in n.children() {
            ensure!(
                parent[c.index()].replace(n.index()).is_none(),
                "Invalid model hierarchy."
            );
        }
    }
    let mut meshes = Vec::new();
    let mut source_vertices = 0usize;
    let mut low = Vec3::splat(f32::INFINITY);
    let mut high = Vec3::splat(f32::NEG_INFINITY);
    for n in doc.nodes() {
        let Some(node_mesh) = n.mesh() else { continue };
        let mut world = local[n.index()];
        let mut id = n.index();
        for depth in 0..=128 {
            let Some(parent_id) = parent[id] else { break };
            ensure!(depth < 128, "Cyclic or deeply nested model hierarchy.");
            world = local[parent_id] * world;
            id = parent_id;
        }
        ensure!(world.is_finite(), "Invalid node transform.");
        let normal_matrix = Mat3::from_mat4(world.inverse().transpose());
        for primitive in node_mesh.primitives() {
            if primitive.mode() != gltf::mesh::Mode::Triangles {
                continue;
            }
            let position = primitive
                .get(&Semantic::Positions)
                .context("Missing model positions.")?;
            ensure!(
                position.count() > 0 && position.count() <= 500000,
                "Invalid vertex count."
            );
            source_vertices = source_vertices
                .checked_add(position.count())
                .context("Vertex count overflow.")?;
            ensure!(
                source_vertices <= 1_000_000,
                "Too many instanced source vertices."
            );
            let indices = primitive.indices();
            let count = indices
                .as_ref()
                .map_or(position.count(), gltf::Accessor::count);
            ensure!(
                count > 0 && count % 3 == 0 && count <= 1_500_000,
                "Invalid triangle count."
            );
            spend(
                &mut total,
                count
                    .checked_mul(std::mem::size_of::<Vertex>())
                    .context("Invalid vertex count.")?,
            )?;
            let positions = floats::<3>(position, &buffers)?;
            let mut vertices = vec![
                Vertex {
                    color: [255; 4],
                    ..Default::default()
                };
                positions.len()
            ];
            for (v, p) in vertices.iter_mut().zip(positions) {
                let pos = world.transform_point3(p.into());
                ensure!(pos.is_finite(), "Invalid mesh position.");
                low = low.min(pos);
                high = high.max(pos);
                v.p = pos.to_array();
            }
            let mut flags = 0;
            for (kind, a) in primitive.attributes() {
                ensure!(a.count() == vertices.len(), "Attribute count mismatch.");
                macro_rules! set {
                    ($dim:literal,$field:ident,$flag:expr,$f:expr) => {{
                        for (v, raw) in vertices.iter_mut().zip(floats::<$dim>(a, &buffers)?) {
                            v.$field = ($f)(raw);
                        }
                        flags |= $flag;
                    }};
                }
                match kind {
                    Semantic::Normals => set!(3, normal, 1, |x: [f32; 3]| (normal_matrix
                        * Vec3::from(x))
                    .normalize_or_zero()
                    .to_array()),
                    Semantic::TexCoords(0) => set!(2, uv, 2, |v| v),
                    Semantic::TexCoords(1) => set!(2, uv2, 8, |v| v),
                    Semantic::Tangents => set!(4, tangent, 16, |v| v),
                    Semantic::Colors(0) if a.dimensions().multiplicity() == 3 => {
                        set!(3, color, 4, |v: [f32; 3]| rgba([v[0], v[1], v[2], 1.]))
                    }
                    Semantic::Colors(0) => set!(4, color, 4, rgba),
                    _ => {}
                }
            }
            let reader = primitive.reader(|buf| buffers.get(buf.index()).map(Vec::as_slice));
            let indices: Vec<u32> = if indices.is_some() {
                reader
                    .read_indices()
                    .context("Invalid triangle indices.")?
                    .into_u32()
                    .collect()
            } else {
                (0..vertices.len() as u32).collect()
            };
            let material = primitive.material().index().map_or(0, |i| i + 1);
            for chunk in indices.chunks(VERTICES_PER_UPLOAD) {
                let triangles = chunk
                    .iter()
                    .map(|&ix| {
                        vertices
                            .get(ix as usize)
                            .copied()
                            .context("Triangle index out of bounds.")
                    })
                    .collect::<Result<Vec<_>>>()?;
                meshes.push(Mesh {
                    material,
                    flags,
                    vertices: triangles,
                });
            }
        }
    }
    ensure!(
        !meshes.is_empty() && meshes.len() <= 4096,
        "Invalid accessory mesh count."
    );
    Ok(CpuModel {
        meshes,
        materials,
        images: textures,
        bounds: [low.x, low.y, low.z, high.x, high.y, high.z],
        bytes: total,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn model_applies_node_transforms_and_rejects_truncated_buffers() {
        // Small self-contained indexed glTF with two transformed instances.
        let mut bin: Vec<u8> = Vec::new();
        for p in [[0f32, 0., 0.], [1., 0., 0.], [0., 1., 0.]] {
            for x in p {
                bin.extend(x.to_le_bytes());
            }
        }
        let j = serde_json::json!({"asset":{"version":"2.0"},"buffers":[{"byteLength":36}],"bufferViews":[{"buffer":0,"byteLength":36}],
            "accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3","min":[0,0,0],"max":[1,1,0]}],
            "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],"nodes":[{"mesh":0},{"mesh":0,"translation":[3,0,0]}],"scenes":[{"nodes":[0,1]}],"scene":0});
        let mut json = serde_json::to_vec(&j).unwrap();
        while json.len() % 4 != 0 {
            json.push(b' ');
        }
        let mut bytes = b"glTF".to_vec();
        bytes.extend(2u32.to_le_bytes());
        bytes.extend(((28 + bin.len() + json.len()) as u32).to_le_bytes());
        bytes.extend((json.len() as u32).to_le_bytes());
        bytes.extend(b"JSON");
        bytes.extend(json);
        bytes.extend((bin.len() as u32).to_le_bytes());
        bytes.extend(b"BIN\0");
        bytes.extend(bin);
        let model = decode_model(&bytes).unwrap();
        assert_eq!(model.meshes.len(), 2);
        assert_eq!(model.bounds, [0., 0., 0., 4., 1., 0.]);
        assert_eq!(model.meshes[1].vertices[0].p, [3., 0., 0.]);
        bytes.truncate(bytes.len() - 5);
        assert!(decode_model(&bytes).is_err());
    }
    #[test]
    fn all_prepared_bundled_accessories_and_handheld_models_load() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("assets");
        // This suite also runs before generated assets are installed.
        if !root.join("manifest.json").exists() {
            return;
        }
        for dir in ["gear", "accessories"] {
            for file in std::fs::read_dir(root.join(dir)).unwrap().flatten() {
                let path = file.path();
                if path.extension().is_none_or(|s| s != "glb") {
                    continue;
                }
                let model = decode_model(&std::fs::read(&path).unwrap())
                    .unwrap_or_else(|e| panic!("{}: {e:#}", path.display()));
                assert!(
                    model
                        .meshes
                        .iter()
                        .all(|m| m.vertices.len() <= VERTICES_PER_UPLOAD)
                );
            }
        }
    }
}
