.PHONY: all
all: format

.PHONY: format
format: format-black format-js

.PHONY: update
update:
	npm run update --silent

.PHONY: format-black
format-black:
	python -m black --line-length=120 --exclude node_modules -v .

.PHONY: format-js
format-js:
	npm run format --silent
