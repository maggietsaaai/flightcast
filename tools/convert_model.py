"""Convert a LightGBM text model to a compact JSON the browser evaluator reads."""
import json, sys

def parse(path):
    txt = open(path).read()
    head, _, rest = txt.partition("\nTree=")
    hdr = dict(l.split("=", 1) for l in head.splitlines() if "=" in l)
    feats = hdr["feature_names"].split()
    trees = []
    for block in ("Tree=" + rest).split("\nTree=")[0:]:
        pass
    blocks = txt.split("\nTree=")[1:]
    for b in blocks:
        b = b.split("\nend of trees")[0]
        kv = dict(l.split("=", 1) for l in b.splitlines() if "=" in l)
        nl = int(kv["num_leaves"])
        lv = [float(x) for x in kv["leaf_value"].split()]
        t = {"v": [float(f"{x:.7g}") for x in lv]}
        if nl > 1:
            t["f"] = [int(x) for x in kv["split_feature"].split()]
            t["t"] = [float(x) for x in kv["threshold"].split()]
            t["d"] = [int(x) for x in kv["decision_type"].split()]
            t["l"] = [int(x) for x in kv["left_child"].split()]
            t["r"] = [int(x) for x in kv["right_child"].split()]
            if int(kv.get("num_cat", 0)) > 0:
                t["cb"] = [int(x) for x in kv["cat_boundaries"].split()]
                t["ct"] = [int(x) for x in kv["cat_threshold"].split()]
        sh = float(kv.get("shrinkage", 1))
        trees.append(t)
    obj = hdr["objective"].split()[0]
    return {"objective": obj, "features": feats, "trees": trees}

if __name__ == "__main__":
    m = parse(sys.argv[1])
    json.dump(m, open(sys.argv[2], "w"), separators=(",", ":"))
    print(sys.argv[2], len(m["trees"]), "trees", m["objective"])
