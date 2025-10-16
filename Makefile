.PHONY: all
all: format

.PHONY: format
format: format-black

.PHONY: format-black
format-black:
	python -m black --line-length=120 --exclude node_modules -v .
