# -*- coding: utf-8 -*-
"""Plan ciclista <-> Intervals.icu. Solo usa Python, sin instalar nada más.
1) Manda a tu calendario de Intervals la última semana descargada de la app.
2) Baja los archivos originales de tus salidas a la carpeta "Salidas"."""
import base64, datetime as dt, getpass, gzip, json, os, re, subprocess, sys, urllib.error, urllib.parse, urllib.request
from pathlib import Path

API = os.environ.get('INTERVALS_URL', 'https://intervals.icu') + '/api/v1'
AQUI = Path(__file__).resolve().parent
CLAVE = Path.home() / '.plan-ciclista-clave'
SALIDAS = AQUI / 'Salidas'
ID = re.compile(r'^plan-ciclista-\d{4}-\d{2}-\d{2}$')


class Error(Exception):
    pass


def pedir(metodo, ruta, clave, datos=None):
    req = urllib.request.Request(API + ruta, method=metodo, data=None if datos is None else json.dumps(datos).encode('utf-8'))
    req.add_header('Authorization', 'Basic ' + base64.b64encode(('API_KEY:' + clave).encode()).decode())
    req.add_header('User-Agent', 'plan-ciclista/1.0')
    if datos is not None:
        req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise Error('Intervals no acepta la clave (%d).' % e.code)
        raise Error('Intervals ha respondido con un error (%d): %s' % (e.code, e.read(200).decode('utf-8', 'replace')))
    except urllib.error.URLError as e:
        raise Error('No hay conexión con Intervals: %s' % e.reason)


def obtener_clave():
    if CLAVE.exists():
        c = CLAVE.read_text().strip()
        if c:
            return c
    print('Primera vez: necesito tu clave de Intervals.')
    print('Está en intervals.icu > Ajustes > Developer Settings > API Key.')
    print('Se guarda solo en este ordenador. Al pegarla no se ve nada: es normal.')
    c = getpass.getpass('Pega la clave y pulsa Intro: ').strip()
    if not c:
        raise Error('No has escrito ninguna clave.')
    pedir('GET', '/athlete/0/activities?oldest=%s&newest=%s' % (hoy(), hoy()), c)
    fd = os.open(str(CLAVE), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f:
        f.write(c)
    print('Clave correcta y guardada.\n')
    return c


def hoy():
    return dt.date.today().isoformat()


def buscar_semana():
    c = [p for d in (Path.home() / 'Downloads', Path.home() / 'Descargas', AQUI) if d.is_dir() for p in d.glob('semana-*.json')]
    return max(c, key=lambda p: p.stat().st_mtime) if c else None


def enviar_semana(clave):
    f = buscar_semana()
    if not f:
        print('SESIONES: no encuentro ninguna semana. En la app: Plan > Semana para Intervals.')
        return
    try:
        d = json.loads(f.read_text(encoding='utf-8'))
        ok = d.get('app') == 'plan-ciclista'
        ev = [e for e in d['events'] if ID.match(e['external_id']) and e['external_id'][-10:] >= hoy()]
        libres = [i for i in d['rest'] if ID.match(i) and i[-10:] >= hoy()]
    except (ValueError, KeyError, TypeError, AttributeError):
        ok = False
    if not ok:
        raise Error('El archivo %s no es una semana de la app.' % f.name)
    if not ev and not libres:
        print('SESIONES: %s es de días que ya han pasado. Descarga la semana nueva.' % f.name)
        return
    print('SESIONES de %s:' % f.name)
    for e in ev:
        print('   %s  %s' % (e['external_id'][-10:], e['name']))
    if input('¿Las pongo en tu calendario de Intervals? (s/n) ').strip().lower()[:1] != 's':
        print('No he enviado nada.')
        return
    if ev:
        campos = ('category', 'type', 'start_date_local', 'name', 'description', 'external_id')
        pedir('POST', '/athlete/0/events/bulk?upsert=true', clave, [{k: e[k] for k in campos} for e in ev])
    if libres:  # días que antes tenían sesión de la app y ahora no
        pedir('PUT', '/athlete/0/events/bulk-delete', clave, [{'external_id': i} for i in libres])
    print('Enviadas: %d.' % len(ev))


def bajar_salidas(clave):
    SALIDAS.mkdir(exist_ok=True)
    dias = 14 if any(SALIDAS.iterdir()) else 42
    desde = (dt.date.today() - dt.timedelta(days=dias)).isoformat()
    lista = json.loads(pedir('GET', '/athlete/0/activities?oldest=%s&newest=%s' % (desde, hoy()), clave))
    nuevas, strava, fallos = 0, 0, 0
    for a in lista:
        if a.get('source') == 'STRAVA':
            strava += 1
            continue
        if 'ride' not in str(a.get('type', '')).lower():
            continue
        i = re.sub(r'\W', '', str(a['id']))
        destino = SALIDAS / ('%s-%s.fit' % (str(a.get('start_date_local', ''))[:10], i))
        if destino.exists():
            continue
        try:
            b = pedir('GET', '/activity/%s/file' % urllib.parse.quote(i), clave)
            if b[:2] == b'\x1f\x8b':
                b = gzip.decompress(b)
            if b[8:12] != b'.FIT':
                raise Error('no es .FIT')
            destino.write_bytes(b)
            nuevas += 1
        except (Error, OSError, EOFError) as e:
            fallos += 1
            print('   Salida del %s sin bajar: %s' % (str(a.get('start_date_local', ''))[:10], e))
    print('SALIDAS nuevas (últimos %d días): %d.' % (dias, nuevas))
    if strava:
        print('   %d llegaron por Strava y no se pueden bajar.' % strava)
    if nuevas:
        print('   Súbelas en la app: Forma > Elegir archivos .FIT. Puedes seleccionarlas todas: las repetidas se ignoran.')
        if sys.platform == 'win32':
            os.startfile(SALIDAS)
        elif sys.platform == 'darwin':
            subprocess.call(['open', str(SALIDAS)])


def main():
    print('--- Plan ciclista e Intervals ---\n')
    if '--borrar-clave' in sys.argv:
        if CLAVE.exists():
            CLAVE.unlink()
        print('Clave borrada de este ordenador.')
        return
    try:
        clave = obtener_clave()
    except Error as e:
        print('ERROR:', e)
        return
    for paso in (enviar_semana, bajar_salidas):
        try:
            paso(clave)
        except Error as e:
            print('ERROR:', e)
            if 'clave' in str(e):
                print('Si has cambiado la clave, borra el archivo %s y vuelve a abrir el programa.' % CLAVE)
                return
        print()


if __name__ == '__main__':
    main()
    try:
        input('Pulsa Intro para cerrar.')
    except EOFError:
        pass
