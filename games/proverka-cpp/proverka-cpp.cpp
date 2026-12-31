#include <SDL.h>
int main() {
    SDL_Init(SDL_INIT_VIDEO);
    SDL_Window* w; SDL_Renderer* r;
    SDL_CreateWindowAndRenderer(960, 540, 0, &w, &r);
    float x = 480; bool run = true;
    while (run) {                      // обычный цикл, как на компьютере
        SDL_Event e; while (SDL_PollEvent(&e)) if (e.type == SDL_QUIT) run = false;
        const Uint8* k = SDL_GetKeyboardState(nullptr);
        float speed = k[SDL_SCANCODE_LSHIFT] ? 8 : 4;
        if (k[SDL_SCANCODE_D]) x += speed;
        if (k[SDL_SCANCODE_A]) x -= speed;
        SDL_SetRenderDrawColor(r, 27, 27, 30, 255); SDL_RenderClear(r);
        SDL_SetRenderDrawColor(r, 255, 255, 255, 255);
        SDL_Rect p{(int)x - 20, 250, 40, 40}; SDL_RenderFillRect(r, &p);
        SDL_RenderPresent(r);
        SDL_Delay(16);
    }
    return 0;
}
