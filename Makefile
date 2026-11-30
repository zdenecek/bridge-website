PYTHON=python3


all: site

watch: tournaments cases
	hugo server --minify --disableFastRender --watch  --buildFuture

.PHONY: tournaments cases site clean all

site: tournaments cases
	hugo --minify --buildFuture

tournaments: 
	${PYTHON} bin/convert.py data/tournaments.json en:tournaments,cs:turnaje cs

cases:
	${PYTHON} bin/check-cases.py

clean: 
	./bin/clean.sh en/tournaments cs/turnaje