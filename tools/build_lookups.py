"""Rebuild the serving lookups the web app needs, using the exact split + encoding code from pipeline/."""
import json, math
from pyspark.sql import functions as F
from pipeline import config, gold
from pipeline.spark import get_spark

spark = get_spark()
silver = spark.read.parquet(str(config.SILVER_DIR))
df = gold.assign_splits(silver).cache()
train = df.where(F.col("split") == "train")
n_train = train.count()
gm = train.agg(F.avg("arr_delay")).first()[0]
print("train rows", n_train, "global mean", gm)
_, lookups = gold.target_encode(df, gm)
out = {"global_mean": gm, "n_train": n_train, "smoothing": config.TE_SMOOTHING}
for name, t in lookups.items():
    out[name] = [r.asDict() for r in t.collect()]
# categorical vocab: sorted unique values in train (train_categories)
out["vocab"] = {c: sorted(r[0] for r in train.select(c).distinct().collect()) for c in ["carrier", "origin", "dest"]}
# route catalogue from all data: distance, median scheduled block time, carriers + their typical dep hours
routes = (df.groupBy("origin", "dest", "carrier")
            .agg(F.count(F.lit(1)).alias("n"), F.first("distance").alias("distance"),
                 F.percentile_approx("crs_elapsed_time", 0.5).alias("elapsed"),
                 F.max("flight_date").alias("last_date")))
out["routes"] = [r.asDict() for r in routes.collect()]
for r in out["routes"]:
    r["last_date"] = str(r["last_date"])
# empirical stats on test set to show on the page: actual delay distribution by month (2026)
json.dump(out, open("lookups_raw.json", "w"), default=str)
print({k: len(v) for k, v in out.items() if isinstance(v, list)})
