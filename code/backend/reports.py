import time
from database import get_nodes
from geo import haversine_m
from safety import add_report


def add_report_anywhere(db, lat, lng, categories, description, photo):
    """Store a report at any location. The seeded demo roads are only bumped when the report is close to one."""
    nodes = get_nodes(db)
    best = None
    for e in db.execute("SELECT * FROM edges"):
        a, b = nodes[e["u"]], nodes[e["v"]]
        d = haversine_m((lat, lng), ((a[1] + b[1]) / 2, (a[2] + b[2]) / 2))
        if best is None or d < best[0]:
            best = (d, e)
    if best and best[0] <= 250:
        return add_report(db, lat, lng, categories, description, photo)
    db.execute("INSERT INTO reports(edge_id,lat,lng,categories,description,photo,created) VALUES (?,?,?,?,?,?,?)",
               (None, lat, lng, categories, description, photo, time.time()))
    db.commit()
    return None, None
