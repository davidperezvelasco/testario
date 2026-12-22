use pdfdiet::{compress_bytes, CompressOptions};
use rayon::prelude::*;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

fn collect(dir: &Path, root: &Path, out: &mut Vec<(PathBuf, PathBuf)>) {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                collect(&path, root, out);
            } else if path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("pdf")).unwrap_or(false) {
                let rel = path.strip_prefix(root).unwrap_or(&path).to_path_buf();
                out.push((path, rel));
            }
        }
    }
}

fn process(src: &Path, dst: &Path, opts: &CompressOptions) -> Result<(u64, u64, usize, usize, i64, u128), String> {
    let before = fs::metadata(src).map_err(|e| e.to_string())?.len();
    let t0 = Instant::now();
    let input = fs::read(src).map_err(|e| e.to_string())?;
    let (compressed, stats) = compress_bytes(&input, opts).map_err(|e| format!("{e}"))?;
    // Si el resultado no es más pequeño, se conserva el original byte a byte.
    let output = if compressed.len() < input.len() { compressed } else { input };
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(dst, &output).map_err(|e| e.to_string())?;
    Ok((before, output.len() as u64, stats.images_total, stats.images_recompressed, stats.stream_bytes_saved, t0.elapsed().as_millis()))
}

fn main() {
    let mut args: Vec<String> = env::args().skip(1).collect();
    let mut dpi: f64 = 200.0;
    let mut quality: u8 = 85;
    let mut i = 0;
    while i < args.len() {
        if args[i] == "--dpi" && i + 1 < args.len() { dpi = args[i + 1].parse().unwrap_or(dpi); args.drain(i..=i+1); }
        else if args[i] == "--quality" && i + 1 < args.len() { quality = args[i + 1].parse().unwrap_or(quality); args.drain(i..=i+1); }
        else { i += 1; }
    }
    if args.len() < 2 {
        eprintln!("Uso: pdf_opt <carpeta_entrada> <carpeta_salida> [--dpi 200] [--quality 85]");
        std::process::exit(2);
    }
    let src = Path::new(&args[0]);
    let out = Path::new(&args[1]);
    let mut files = Vec::new();
    collect(src, src, &mut files);
    files.sort();
    let opts = CompressOptions::default().target_dpi(dpi).jpeg_quality(quality).strip_jpeg_metadata(true);
    println!("PDFs: {} | dpi={} quality={}", files.len(), dpi, quality);
    let t0 = Instant::now();
    let results: Vec<_> = files.par_iter().map(|(path, rel)| {
        let dst = out.join(rel);
        let r = process(path, &dst, &opts);
        (rel.to_string_lossy().to_string(), r)
    }).collect();
    let mut total_before = 0u64;
    let mut total_after = 0u64;
    let mut fails = 0usize;
    for (name, r) in results {
        match r {
            Ok((b, a, imgs, rec, saved, ms)) => {
                total_before += b; total_after += a;
                let pct = if b > 0 { (a as f64 - b as f64) / b as f64 * 100.0 } else { 0.0 };
                println!("ok  {:>6.1}%  {:>8.1} KB -> {:>8.1} KB  imgs {}/{}  streams {:+.1} KB  {:>4}ms  {}", pct, b as f64 / 1024.0, a as f64 / 1024.0, rec, imgs, saved as f64 / 1024.0, ms, name);
            }
            Err(e) => { fails += 1; println!("ERR {name}: {e}"); }
        }
    }
    if fails > 0 { std::process::exit(1); }
    println!("\nResumen: {} ok, {} fallos; {:.1} MB -> {:.1} MB ({:+.1}%) en {:.2}s",
        files.len().saturating_sub(fails), fails,
        total_before as f64 / 1048576.0, total_after as f64 / 1048576.0,
        if total_before > 0 { (total_after as f64 - total_before as f64) / total_before as f64 * 100.0 } else { 0.0 },
        t0.elapsed().as_secs_f64());
}
