import pytest
from orbital_watch.atlas_catalog import FIELDS, catalog


def test_bulk_catalog():
    header = ",".join(("NORAD_CAT_ID", *FIELDS))
    result = catalog("\ufeff" + header + '\n00005,"A, B",1958-002B,PAY,US,1958-03-17,AFETR,,?\n6,short')
    assert list(result["entries"]) == ["5"]
    assert result["entries"]["5"][0] == "A, B"
    assert result["entries"]["5"][6] == ""


@pytest.mark.parametrize("text", ["<html>denied</html>", ",".join(("NORAD_CAT_ID", *FIELDS))])
def test_reject_unavailable_catalog(text):
    with pytest.raises(ValueError):
        catalog(text)
