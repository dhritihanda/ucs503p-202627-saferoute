import sqlite3
from database import DB_PATH, init_db

NODES = [
    ("G1", "Thapar Gate 1", 30.3545, 76.3640), ("A", "Bus Stand Rd Jn", 30.3560, 76.3650),
    ("B", "Library Block", 30.3575, 76.3665), ("C", "Model Town Chowk", 30.3560, 76.3675),
    ("D", "Station Rd Jn", 30.3580, 76.3685), ("E", "Campus Rd Jn", 30.3590, 76.3660),
    ("F", "Campus Rd North", 30.3600, 76.3680), ("BUS", "Rajpura Bus Stand", 30.3610, 76.3700),
    # more places, so that most trips have more than one sensible way to go
    ("H", "Hostel Block", 30.3535, 76.3660), ("S", "Sports Complex", 30.3548, 76.3680),
    ("M", "Main Market", 30.3575, 76.3705), ("Q", "Canteen Square", 30.3570, 76.3638),
    ("N", "North Gate", 30.3612, 76.3660),
]
EDGES = [
    ("G1", "A", "Bus Stand Rd", .10, "Well-lit main road"),
    ("A", "C", "Model Town Ln", .80, "Dim stretch, 80m"),
    ("C", "D", "Model Town Ln", .70, "Isolated, no foot traffic"),
    ("D", "BUS", "Station Rd", .30, "Mixed reports"),
    ("A", "B", "Bus Stand Rd", .10, "Well-lit, foot traffic"),
    ("B", "E", "Campus Rd", .10, "Verified safe"),
    ("E", "F", "Campus Rd", .15, "Verified safe"),
    ("F", "BUS", "Campus Rd", .10, "Verified safe, shops open"),
    ("B", "D", "Link Ln", .50, "Poorly lit after 8 pm"),
    # south side: hostels, sports ground and the market
    ("G1", "H", "Hostel Path", .45, "Unlit stretch behind the hostels"),
    ("H", "S", "Sports Rd", .20, "Open ground, floodlights"),
    ("S", "C", "Back Lane", .60, "Few people around after dark"),
    ("S", "M", "Market Rd", .15, "Busy, shops open late"),
    ("M", "D", "Market Link", .20, "Well lit, CCTV"),
    ("M", "BUS", "Rajpura Rd", .25, "Traffic, a few dark spots"),
    # west side: canteen and the garden shortcut
    ("G1", "Q", "Canteen Rd", .15, "Busy until late"),
    ("Q", "B", "Canteen Rd", .15, "Busy until late"),
    ("Q", "E", "Garden Path", .55, "Dark garden path, shortcut"),
    # north gate
    ("E", "N", "Campus Rd", .10, "Verified safe, guard post"),
    ("N", "F", "Campus Rd North", .15, "Verified safe"),
]


def seed():
    init_db()
    conn = sqlite3.connect(DB_PATH)
    if not conn.execute("SELECT 1 FROM edges").fetchone():
        conn.executemany("INSERT INTO nodes VALUES (?,?,?,?)", NODES)
        conn.executemany("INSERT INTO edges(u,v,name,risk,note) VALUES (?,?,?,?,?)", EDGES)
        conn.execute("INSERT INTO contacts(name,phone) VALUES ('Mom','+91 98765 43210')")
    conn.commit()
    conn.close()


if __name__ == "__main__":
    seed()
    print("Database seeded.")