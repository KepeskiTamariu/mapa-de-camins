# Recorta a Cataluña y alrededores el archivo de caminos de BRouter y lo corta en cuadros de 1/8 de grado.
# Uso, desde la raíz: python3 motor/preparar.py E0_N40.rd5   (de https://brouter.de/brouter/segments4/)
import os, struct, sys
f = open(sys.argv[1], 'rb').read(); D = 32; VACIO = 4096
i25 = struct.unpack('>25q', f[:200]); idx = [v & 0xffffffffffff for v in i25]; version = i25[0] >> 48
TABLA = []
for i in range(256):
    c = i
    for _ in range(8): c = c >> 1 ^ (0xEDB88320 if c & 1 else 0)
    TABLA.append(c)
def crc(b):  # como el de BRouter: sin invertir al final
    c = 0xffffffff
    for x in b: c = c >> 8 ^ TABLA[(c ^ x) & 255]
    return struct.unpack('>i', struct.pack('>I', c))[0]
cola = f[idx[24]:]; crcs = struct.unpack('>25i', cola[12:112])
assert struct.unpack('>i', cola[8:12])[0] == crc(f[:200]) ^ 2, 'formato desconocido'
# Cuadros: los límites de la web (0,10-3,45 E; 40,45-42,95 N) y uno más a cada lado.
X0, X1, Y0, Y1 = int(.10 * 8) - 1, int(3.45 * 8) + 1, int(.45 * 8) - 1, int(2.95 * 8) + 1
celdas, ind, pos, cab, nuevos = {}, [], 200, bytearray(), list(crcs)
for t in range(25):
    o = 200 if t == 0 else idx[t - 1]; lon, lat = t // 5, t % 5; fin = []; a2 = VACIO
    if o != idx[t]:
        s = f[o:o + 4096]; assert crc(s) == crcs[t]; pi = struct.unpack('>1024i', s)
        for i in range(1024):
            x, y = lon * D + i % D, lat * D + i // D; a = pi[i - 1] if i else VACIO
            if X0 <= x // 4 <= X1 and Y0 <= y // 4 <= Y1: celdas[x, y] = f[o + a:o + pi[i]]; a2 += pi[i] - a
            fin.append(a2)
        if a2 > VACIO: s = struct.pack('>1024i', *fin); cab += s; nuevos[t] = crc(s); pos += a2
    ind.append(pos | version << 48)
ini = struct.pack('>25q', *ind)
cab = ini + bytes(cab) + cola[:8] + struct.pack('>i', crc(ini) ^ 2) + struct.pack('>25i', *nuevos) + cola[112:]
os.makedirs('caminos', exist_ok=True)
for n in os.listdir('caminos'): os.remove('caminos/' + n)
open('caminos/cab.bin', 'wb').write(cab); total = n = 0
for by in range(40):
    for bx in range(40):
        b = b''.join(celdas.get((bx * 4 + i % 4, by * 4 + i // 4), b'') for i in range(16))
        if b: open(f'caminos/{bx}_{by}.bin', 'wb').write(b); total += len(b); n += 1
print(n, 'cuadros,', round(total / 1e6, 1), 'MB')
