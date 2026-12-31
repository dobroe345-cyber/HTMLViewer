# Ходьба: WASD, бег: Shift
import pygame

pygame.init()
screen = pygame.display.set_mode((960, 540))
clock = pygame.time.Clock()
x, y, step = 480.0, 270.0, 0.0

running = True
while running:
    dt = clock.tick(60) / 1000
    for event in pygame.event.get():
        if event.type == pygame.QUIT:
            running = False

    keys = pygame.key.get_pressed()
    sprint = keys[pygame.K_LSHIFT]
    speed = 320 if sprint else 160
    mx = keys[pygame.K_d] - keys[pygame.K_a]
    my = keys[pygame.K_s] - keys[pygame.K_w]
    x += mx * speed * dt
    y += my * speed * dt
    if mx or my:
        step += dt * (16 if sprint else 9)

    screen.fill((27, 27, 30))
    for gx in range(0, 960, 80):
        pygame.draw.line(screen, (52, 52, 56), (gx, 0), (gx, 540))
    for gy in range(0, 540, 80):
        pygame.draw.line(screen, (52, 52, 56), (0, gy), (960, gy))
    swing = 10 if (mx or my) and int(step) % 2 else 0
    pygame.draw.circle(screen, (235, 235, 238), (x, y - 30), 12)
    pygame.draw.line(screen, (235, 235, 238), (x, y - 20), (x, y + 10), 7)
    pygame.draw.line(screen, (200, 200, 204), (x, y + 10), (x - 9 + swing, y + 36), 6)
    pygame.draw.line(screen, (200, 200, 204), (x, y + 10), (x + 9 - swing, y + 36), 6)
    pygame.display.flip()
