"""Directed Mantaflow sources. Coordinates are Blender x, -screen depth, height."""

import math as m, random


def builders(domain, flow, ball, fly):
    def jet(a, b, r, t, n, d=1, h=0.6, burn=False, curve=0):
        o = ball(r, a)
        mid = tuple((x + y) * 0.5 for x, y in zip(a, b))
        fly(
            o,
            [(t, a), (t + n // 2, (mid[0] + curve, mid[1], mid[2] + 0.10)), (t + n, b)],
        )
        flow(
            o,
            "BOTH" if burn else "SMOKE",
            (t, t + n - 1),
            density=d,
            heat=h,
            fuel=0.32,
            normal=0.38,
            carry=0.22,
            subframes=2,
        )

    def ignite():
        s = domain("ignite", (7, 7, 6), 112, 42, 1.65, 32, 1.1)
        for i, (x, y, z, r) in enumerate(
            [
                (-0.55, 0.15, 3.55, 0.47),
                (0.13, 0.56, 2.9, 0.34),
                (-1.65, -0.55, 1.12, 0.29),
                (1.14, 0.33, 1.91, 0.32),
                (-1, 0.22, 2.06, 0.23),
                (0.65, -0.48, 1.18, 0.19),
            ]
        ):
            jet(
                (x * 0.23, y * 0.28, 0.38),
                (x, y, z),
                r,
                1 + i % 3,
                8 + i % 4,
                0.85,
                1.1,
                True,
                (-1) ** i * 0.33,
            )
        return s, True, 43, 1, range(1, 43)

    def rise(near):
        name = "emergeNear" if near else "emerge"
        s = domain(name, (7, 7, 4), 96, 79, 1.3, 55, 0.36)
        rng = random.Random(36 + near)
        for i, ang in enumerate(
            (
                [0.16, 1.8, 2.6, 3.15, 3.6, 4.8]
                if near
                else [0, 0.4, 1.35, 2.65, 4.1, 5.75]
            )
        ):
            x, y = m.cos(ang), m.sin(ang)
            jet(
                (0.89 * x, 0.89 * y, 0.09),
                (x * rng.uniform(1.6, 2.5), y * 2, rng.uniform(0.3, 1.45)),
                rng.uniform(0.14, 0.29),
                1 + i % 3,
                10 + i * 2,
                0.8,
                0.32,
                False,
                0.14,
            )
            jet(
                (x, y, 0.08),
                (1.55 * x, 1.55 * y, 0.26),
                0.16,
                19 + i * 3,
                13,
                0.54,
                0.22,
            )
        return s, False, 101 if near else 92, 2, range(1, 80, 2)

    def charge():
        s = domain("charge", (10, 8, 4.8), 124, 49, 1.9, 38, 0.55)
        for i, (x, y, z, r) in enumerate(
            [
                (-2.85, -0.55, 0.75, 0.45),
                (-2.1, 1.2, 1.4, 0.31),
                (2.2, 0.6, 1.38, 0.52),
                (2.6, -0.85, 0.63, 0.42),
                (0.95, -1.55, 0.5, 0.27),
                (-0.45, 1.9, 1.6, 0.26),
                (-1.7, -1.4, 0.5, 0.2),
            ]
        ):
            jet(
                (-0.35, 0.1, 0.73),
                (x, y, z),
                r,
                1 + i % 3,
                9 + i % 4,
                0.88,
                0.45,
                False,
                (-1) ** i * 0.3,
            )
        return s, False, 281, 1, range(1, 50)

    def ward():
        s = domain("ward", (17, 17, 3.8), 144, 85, 1.4, 62, 0.36)
        rng = random.Random(21)
        for i in range(24):
            a = i * 6.283 / 24 + rng.uniform(-0.12, 0.12)
            x, y = m.cos(a), m.sin(a)
            r = rng.uniform(4.2, 6.5)
            jet(
                (1.48 * x, 1.48 * y, 0.17),
                (r * x, r * y, rng.uniform(0.18, 0.75)),
                rng.uniform(0.21, 0.48),
                1 + i % 4,
                13 + i % 6,
                0.85,
                0.26,
                False,
                0.22,
            )
        return s, False, 176, 3, range(1, 86, 3)

    def pillar():
        s = domain("pillar", (5, 5, 10), 108, 106, 1.7, 42, 1.4)
        for i in range(11):
            a = i * 2.4
            jet(
                (0.35 * m.cos(a), 0.35 * m.sin(a), 2.3),
                (0.66 * m.sin(a), 0.4 * m.cos(a), 6.1 - i * 0.21),
                0.51 - i * 0.028,
                1 + 6 * i,
                12,
                0.86,
                1.4,
                True,
                0.42 * m.cos(a),
            )
        return s, True, 182, 3, range(1, 107, 3)

    def ink():
        s = domain("ink", (6, 6, 6), 100, 31, 1.8, 38, 0.75)
        for i in range(4):
            jet(
                (0, 0, 0.48),
                (-1.1 + i * 0.41, 0.25 * m.sin(i), 4.1 - 0.39 * i),
                0.23,
                1 + i * 3,
                14,
                0.9,
                0.8,
                True,
                (-1) ** i * 0.52,
            )
        jet((0.1, 0, 0.8), (1.74, 0.13, 2.2), 0.16, 15, 14, 0.7, 0.8, True, -0.2)
        return s, True, 509, 2, range(1, 32)

    def blast():
        s = domain("blast", (21, 14, 11), 148, 94, 1.55, 78, 0.76, centre_x=-2)
        rng = random.Random(77)
        for i in range(14):
            a = i * 2.4
            jet(
                (0.35 * m.sin(a), 0.2, 0.65),
                (rng.uniform(-2.8, 1.85), 2 * m.sin(a), rng.uniform(0.85, 4.9)),
                rng.uniform(0.42, 0.94),
                1 + i % 4,
                10 + i % 5,
                1,
                0.9,
                True,
                0.45 * m.cos(a),
            )
        for i, (x, y, z) in enumerate(
            [
                (-7, 1, 5.8),
                (-6, 2, 5),
                (-7.2, -0.6, 4.6),
                (-5.2, -1, 6.4),
                (-6, -2, 1.6),
                (-7.2, 0.2, 1.15),
                (-4, -2.5, 2.4),
            ]
        ):
            jet(
                (-0.6, 0, 1.2),
                (x, y, z),
                0.31 + 0.08 * (i % 3),
                2,
                14 + i % 3,
                0.93,
                0.68,
                False,
                -0.38,
            )
        return s, True, 568, 3, range(1, 95, 3)

    return dict(
        ignite=ignite,
        emerge=lambda: rise(False),
        emergeNear=lambda: rise(True),
        charge=charge,
        ward=ward,
        pillar=pillar,
        ink=ink,
        blast=blast,
    )
