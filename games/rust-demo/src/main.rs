// Демо на Rust (macroquad): ходьба — WASD, бег — Shift.
use macroquad::prelude::*;

#[macroquad::main("Rust demo")]
async fn main() {
    let mut pos = vec2(0.0, 0.0);
    let mut step = 0.0_f32;
    loop {
        let run = is_key_down(KeyCode::LeftShift);
        let speed = if run { 320.0 } else { 160.0 };
        let mut dir = vec2(0.0, 0.0);
        if is_key_down(KeyCode::W) { dir.y -= 1.0; }
        if is_key_down(KeyCode::S) { dir.y += 1.0; }
        if is_key_down(KeyCode::A) { dir.x -= 1.0; }
        if is_key_down(KeyCode::D) { dir.x += 1.0; }
        let moving = dir != Vec2::ZERO;
        if moving {
            pos += dir.normalize() * speed * get_frame_time();
            step += get_frame_time() * if run { 16.0 } else { 9.0 };
        }

        clear_background(Color::from_rgba(27, 27, 30, 255));
        let (w, h) = (screen_width(), screen_height());
        let mut x = (-pos.x).rem_euclid(80.0);
        while x < w { draw_line(x, 0.0, x, h, 1.0, DARKGRAY); x += 80.0; }
        let mut y = (-pos.y).rem_euclid(80.0);
        while y < h { draw_line(0.0, y, w, y, 1.0, DARKGRAY); y += 80.0; }

        let (cx, cy) = (w / 2.0, h / 2.0);
        let swing = if moving { step.sin() * 10.0 } else { 0.0 };
        draw_circle(cx, cy - 28.0, 11.0, WHITE);
        draw_line(cx, cy - 18.0, cx, cy + 10.0, 7.0, WHITE);
        draw_line(cx, cy + 10.0, cx - 9.0 + swing, cy + 36.0, 6.0, LIGHTGRAY);
        draw_line(cx, cy + 10.0, cx + 9.0 - swing, cy + 36.0, 6.0, LIGHTGRAY);
        next_frame().await
    }
}
