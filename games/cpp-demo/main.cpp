// Демо на C++ (SDL2): ходьба — WASD, бег — Shift, прыжок — пробел.
#include <SDL.h>
#include <emscripten.h>
#include <cmath>

static SDL_Renderer* renderer;
static float px = 480, py = 270, jump = 0, vz = 0, step = 0;
static Uint32 last = 0;

static void rect(int x, int y, int w, int h, int c) {
    SDL_SetRenderDrawColor(renderer, c, c, c, 255);
    SDL_Rect r{x, y, w, h};
    SDL_RenderFillRect(renderer, &r);
}

static void frame() {
    SDL_Event e;
    while (SDL_PollEvent(&e)) {}

    Uint32 now = SDL_GetTicks();
    float dt = std::fmin((now - last) / 1000.0f, 0.05f);
    last = now;

    const Uint8* k = SDL_GetKeyboardState(nullptr);
    bool run = k[SDL_SCANCODE_LSHIFT];
    float speed = run ? 320.0f : 160.0f;
    float mx = k[SDL_SCANCODE_D] - k[SDL_SCANCODE_A];
    float my = k[SDL_SCANCODE_S] - k[SDL_SCANCODE_W];
    px += mx * speed * dt;
    py += my * speed * dt;
    if (mx != 0 || my != 0) step += dt * (run ? 16 : 9);
    if (k[SDL_SCANCODE_SPACE] && jump <= 0) vz = 360;
    jump += vz * dt;
    vz -= 900 * dt;
    if (jump < 0) { jump = 0; vz = 0; }

    SDL_SetRenderDrawColor(renderer, 27, 27, 30, 255);
    SDL_RenderClear(renderer);
    for (int x = 0; x < 960; x += 80) rect(x, 0, 1, 540, 52);
    for (int y = 0; y < 540; y += 80) rect(0, y, 960, 1, 52);

    int x = static_cast<int>(px), y = static_cast<int>(py - jump);
    int swing = (mx != 0 || my != 0) ? static_cast<int>(std::sin(step) * 10) : 0;
    rect(x - 14, static_cast<int>(py) + 34, 28, 6, 12);   // тень
    rect(x - 11, y - 44, 22, 22, 235);                    // голова
    rect(x - 9, y - 20, 18, 30, 235);                     // тело
    rect(x - 9 + swing, y + 10, 7, 26, 200);              // ноги
    rect(x + 2 - swing, y + 10, 7, 26, 200);
    SDL_RenderPresent(renderer);
}

int main() {
    SDL_Init(SDL_INIT_VIDEO);
    SDL_Window* window;
    SDL_CreateWindowAndRenderer(960, 540, 0, &window, &renderer);
    last = SDL_GetTicks();
    emscripten_set_main_loop(frame, 0, 1);
    return 0;
}
